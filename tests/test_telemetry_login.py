from unittest.mock import MagicMock, Mock

import pytest

from app.services import telemetry_login as login


@pytest.mark.parametrize("raw", ["", "  ", "\u200b", "a\x16b", "x\ny", "x\u200by", "ñ", "x" * 129])
def test_rejects_hidden_or_invalid_input(raw):
    with pytest.raises(ValueError):
        login.normalize(raw)


def test_copy_edges_only():
    assert login.normalize(" \t\ufeffAb  C!1\u200b\r\n ") == "Ab  C!1"
    assert login.normalize("x" * 128) == "x" * 128


@pytest.mark.parametrize("status,expected", [
    ("UNAUTHENTICATED", "AUTH"), ("PERMISSION_DENIED", "DENIED"),
    ("UNAVAILABLE", "OFFLINE"), ("RESOURCE_EXHAUSTED", "LIMIT"),
    ("DEADLINE_EXCEEDED", "TIMEOUT"), ("UNIMPLEMENTED", "SCHEMA"), ("UNKNOWN", "ERROR"),
])
def test_probe_maps_errors_and_closes_stream(monkeypatch, caplog, status, expected):
    grpc = pytest.importorskip("grpc")
    channel = MagicMock()
    monkeypatch.setattr(grpc, "insecure_channel", Mock(return_value=channel))
    rpc = channel.__enter__.return_value.unary_stream.return_value
    error = grpc.RpcError("fixture-only")
    error.code = lambda: getattr(grpc.StatusCode, status)
    rpc.return_value.__next__.side_effect = error
    assert login.probe("fixture-only") == expected
    rpc.return_value.cancel.assert_called_once()
    channel.__exit__.assert_called_once()
    assert "fixture-only" not in caplog.text


@pytest.mark.parametrize("valid", [True, False])
def test_probe_only_calls_read_on_localhost(monkeypatch, valid):
    grpc = pytest.importorskip("grpc")
    channel = MagicMock()
    factory = Mock(return_value=channel)
    monkeypatch.setattr(grpc, "insecure_channel", factory)
    stream = channel.__enter__.return_value.unary_stream
    call = stream.return_value.return_value
    call.__next__.return_value.HasField.return_value = valid
    assert login.probe("fixture-only") == ("OK" if valid else "SCHEMA")
    assert factory.call_args.args[0] == "127.0.0.1:2942"
    assert stream.call_args.args[0].endswith("/TelemetryStream")
    assert stream.return_value.call_args.kwargs["metadata"] == (("authorization", "Bearer fixture-only"),)
    call.cancel.assert_called_once()


def test_vault_write_only_generic_local_record(monkeypatch):
    vault = login.WindowsVault.__new__(login.WindowsVault)
    api = vault.api = Mock()

    def write(pointer, flags):
        item = pointer._obj
        assert item.TargetName == login.TARGET
        assert item.Type == 1 and item.Persist == 2 and flags == 0
        assert login.ct.string_at(item.CredentialBlob, item.CredentialBlobSize) == b"fixture"
        return True

    api.CredWriteW.side_effect = write
    vault.save("fixture")
    vault.forget()
    api.CredDeleteW.assert_called_once_with(login.TARGET, 1, 0)
    api.CredWriteW.side_effect = None
    api.CredWriteW.return_value = False
    with pytest.raises(OSError):
        vault.save("fixture")
