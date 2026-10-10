from fastapi.testclient import TestClient


class RevisionClient(TestClient):
    """Legacy regression calls opt into the new precondition contract.

    Real concurrency/missing-header tests use the unmodified TestClient.
    There is no automatic retry on conflict, and no external HTTP traffic.
    """

    def request(self, method, url, **kwargs):
        path = str(url).split("?", 1)[0]
        if method.upper() in {"POST", "PUT", "DELETE"} and (
            path == "/api/buttons" or path.startswith("/api/buttons/")
            or path in {"/api/backup/import", "/api/afk/settings"}
        ):
            headers = dict(kwargs.get("headers") or {})
            if not any(key.lower() == "if-match" for key in headers):
                revision = super().request("GET", "/api/config/revision").json()["revision"]
                headers["If-Match"] = revision
            kwargs["headers"] = headers
        return super().request(method, url, **kwargs)
