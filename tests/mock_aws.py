"""Offline AWS SDK stub & Lambda loader for unit testing without network/credentials."""
import importlib.util
import os
import sys
import types
from pathlib import Path
from unittest.mock import MagicMock

ROOT_DIR = Path(__file__).resolve().parent.parent


class StubClientError(Exception):
    """Minimal botocore.exceptions.ClientError replacement for offline tests."""

    def __init__(self, error_response, operation_name="Operation"):
        self.response = error_response
        self.operation_name = operation_name
        code = error_response.get("Error", {}).get("Code", "Unknown")
        msg = error_response.get("Error", {}).get("Message", "")
        super().__init__(f"An error occurred ({code}) when calling {operation_name}: {msg}")


class _KeyExpr:
    def __init__(self, name):
        self.name = name

    def eq(self, value):
        return ("eq", self.name, value)


def ensure_boto_stubs():
    """Install lightweight boto3/botocore stubs if boto3 is not installed locally."""
    if "botocore.exceptions" not in sys.modules:
        botocore_mod = types.ModuleType("botocore")
        botocore_cfg = types.ModuleType("botocore.config")
        botocore_exc = types.ModuleType("botocore.exceptions")

        class Config:
            def __init__(self, **kwargs):
                self.kwargs = kwargs

        botocore_cfg.Config = Config
        botocore_exc.ClientError = StubClientError
        botocore_mod.config = botocore_cfg
        botocore_mod.exceptions = botocore_exc
        sys.modules["botocore"] = botocore_mod
        sys.modules["botocore.config"] = botocore_cfg
        sys.modules["botocore.exceptions"] = botocore_exc

    if "boto3" not in sys.modules:
        boto3_mod = types.ModuleType("boto3")
        ddb_mod = types.ModuleType("boto3.dynamodb")
        cond_mod = types.ModuleType("boto3.dynamodb.conditions")
        cond_mod.Key = _KeyExpr
        ddb_mod.conditions = cond_mod
        boto3_mod.dynamodb = ddb_mod
        boto3_mod.client = MagicMock()
        boto3_mod.resource = MagicMock()
        sys.modules["boto3"] = boto3_mod
        sys.modules["boto3.dynamodb"] = ddb_mod
        sys.modules["boto3.dynamodb.conditions"] = cond_mod


def get_client_error_class():
    """Return the active ClientError class (real botocore or StubClientError)."""
    ensure_boto_stubs()
    from botocore.exceptions import ClientError

    return ClientError


def load_lambda(rel_path, env_vars):
    """Load a Lambda module cleanly with mocked boto3 clients and isolated env vars."""
    ensure_boto_stubs()
    import boto3

    clients = {
        "s3": MagicMock(),
        "rekognition": MagicMock(),
        "sns": MagicMock(),
    }
    table_mock = MagicMock()
    ddb_resource = MagicMock()
    ddb_resource.Table.return_value = table_mock

    orig_client = boto3.client
    orig_resource = boto3.resource
    orig_env = {k: os.environ.get(k) for k in env_vars}

    boto3.client = lambda service, **kwargs: clients.setdefault(service, MagicMock())
    boto3.resource = lambda service, **kwargs: ddb_resource
    for k, v in env_vars.items():
        os.environ[k] = str(v)

    try:
        file_path = ROOT_DIR / rel_path
        module_name = f"test_mod_{rel_path.replace('/', '_').replace('.', '_')}"
        spec = importlib.util.spec_from_file_location(module_name, str(file_path))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        boto3.client = orig_client
        boto3.resource = orig_resource
        for k, prev in orig_env.items():
            if prev is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = prev

    return module, {"clients": clients, "table": table_mock}
