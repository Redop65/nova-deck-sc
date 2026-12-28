"""MFD configuration and read-only runtime routes; no actions or shared navigation."""
import asyncio
import json
import logging
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse

from app.backup import BackupError
from app.mfd.models import DocumentError
from app.mfd.service import MfdService
from app.mfd.runtime import WidgetRuntime
from app.mfd import telemetry
from app.mfd.cockpits import factory_cockpits, installed_cockpits
from app.mfd.designer import DesignerService, ConfirmationRequired
from app.mfd.templates.service import TemplateService, TemplateConfirmationRequired
from app.mfd.ships import ROLES, template
from app.services.geography import SYSTEMS

LIMIT = 2 * 1024 * 1024
LOGGER = logging.getLogger("nova_deck")


async def local_document(request: Request):
    # No CORS relaxation. Browser writes must originate at this exact server.
    # Origin-less CLI requests are allowed on the trusted LAN, not authenticated.
    origin = request.headers.get("origin")
    expected = urlsplit(str(request.url))
    try:
        parsed = urlsplit(origin or "")
    except ValueError as exc:
        raise HTTPException(403, "Origin inválido; abre el panel desde la URL local del servidor.") from exc
    if origin and (parsed.scheme, parsed.netloc) != (expected.scheme, expected.netloc):
        raise HTTPException(403, "Origen no permitido: abre el panel desde la URL local del servidor.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > LIMIT:
            raise HTTPException(413, "El documento MFD supera el límite de 2 MB.")
        body.extend(chunk)
    try:
        return json.loads(body.decode("utf-8-sig"))
    except (UnicodeError, ValueError, RecursionError) as exc:
        raise HTTPException(422, f"JSON MFD mal formado: {exc}") from exc


def install_mfd_api(app):
    service = MfdService(app.state.config, app.state.backup)
    app.state.mfd = service
    runtime = WidgetRuntime(service)
    app.state.widgets = runtime
    designer = DesignerService(service, runtime)
    app.state.designer = designer
    ships = app.state.ships
    templates = TemplateService(designer, ships)
    app.state.templates = templates
    router = APIRouter(prefix="/api/mfd", tags=["MFD configuration"])

    @app.exception_handler(DocumentError)
    async def invalid_mfd(request, exc):
        LOGGER.warning("MFD rechazado: %s", exc)
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    def respond(response, payload):
        revision = service.store.revision()
        response.headers["ETag"] = revision
        response.headers["Cache-Control"] = "no-store"
        return {**payload, "revision": revision}

    def kind_or_404(kind):
        if kind not in {"mfd", "mfd-data"}:
            raise HTTPException(404, "Documento MFD desconocido")

    @router.get("/revision")
    def revisions(response: Response):
        with service.store.locked():
            documents = {}
            for kind in ("mfd", "mfd-data"):
                try:
                    data, status = service.read(kind)
                    documents[kind] = {"status": status, "schemaVersion": data["schemaVersion"], "documentRevision": data["revision"]}
                except DocumentError as exc:
                    documents[kind] = {"status": "invalid", "error": str(exc)}
            return respond(response, {"ok": True, "documents": documents})

    @router.get("/documents/{kind}")
    def document(kind: str, response: Response):
        kind_or_404(kind)
        with service.store.locked():
            data, status = service.read(kind)
            return respond(response, {"ok": True, "document": data, "status": status})

    @router.post("/documents/{kind}/validate")
    async def validate(kind: str, request: Request, response: Response):
        kind_or_404(kind)
        payload = await local_document(request)
        with service.store.locked():
            data = service.validate(kind, payload)
            return respond(response, {"ok": True, "document": data})

    @router.put("/documents/{kind}")
    async def save(kind: str, request: Request, response: Response):
        kind_or_404(kind)
        payload = await local_document(request)
        try:
            result = await asyncio.to_thread(service.save, kind, payload, request.headers.get("If-Match"))
        except BackupError as exc:
            raise HTTPException(503, str(exc)) from exc
        response.headers["ETag"] = result["revision"]
        response.headers["Cache-Control"] = "no-store"
        return result

    @router.get("/market/{resource}")
    def market_catalog(request: Request, resource: str):
        if request.headers.get("X-Nova-Market") != "catalog":
            raise HTTPException(403, "Consulta el mercado desde NOVA.")
        market = app.state.market
        feed = market if resource == "minerals" else market.feeds.get("refined" if resource == "trade" else resource)
        if feed is None:
            raise HTTPException(404, "Recurso de mercado desconocido.")
        result = feed.catalog()
        if resource == "refined":
            result = {**result, "items": [item for item in result["items"] if item["price"]]}
        return JSONResponse(result, headers={"Cache-Control": "private, no-store",
                                                                  "Cross-Origin-Resource-Policy": "same-origin"})

    private_headers = {"Cache-Control": "private, no-store", "Cross-Origin-Resource-Policy": "same-origin"}

    def mission_access(request):
        if not telemetry.available(request) or request.headers.get("X-Nova-Mission") != "collector":
            raise HTTPException(404, "Panel de misiones no disponible.")

    @router.get("/atlas/{system}")
    async def system_atlas(system: str, request: Request, refresh: bool = False):
        mission_access(request)
        if system not in SYSTEMS:
            raise HTTPException(404, "Sistema no soportado.")
        live = telemetry.summary(app.state.telemetry)["source"] == "SC"
        report = await asyncio.to_thread(app.state.geography.positions.report, system, live=live, refresh=refresh)
        return JSONResponse(report, headers=private_headers)

    @router.get("/geography/{system}")
    def geography(system: str, request: Request):
        mission_access(request)
        if system not in SYSTEMS:
            raise HTTPException(404, "Sistema no soportado.")
        atlas = app.state.geography
        report = atlas.refresh(system)
        if report.get("busy"):
            raise HTTPException(409, "Catálogo actualizándose. Vuelve a consultar en unos segundos.")
        return JSONResponse(report, headers=private_headers)

    def collection(request):
        mission_access(request)
        reader = app.state.telemetry
        sample = telemetry.summary(reader)
        if not (telemetry.loopback(request) or app.state.mission_text_lan or sample["source"] == "DEMO"):
            raise HTTPException(403, "Textos de misiones privados.")
        if sample["status"] != "LIVE" or reader.collector is None:
            raise HTTPException(409, "Sin lectura vigente. Espera la reconexión.")
        return reader.collector

    @router.get("/missions")
    async def missions(request: Request):
        # Copy on the telemetry loop; resolve names outside it, without networking.
        from copy import deepcopy
        observed = deepcopy(collection(request))
        result = await asyncio.to_thread(observed.view, app.state.geography)
        return JSONResponse(result, headers=private_headers)

    @router.post("/missions")
    async def correct_mission(request: Request):
        mission_access(request)
        body = await local_document(request)
        try:
            collection(request).edit(body)
        except LookupError as exc:
            raise HTTPException(409, "La colección cambió. Recarga antes de confirmar.") from exc
        except ValueError as exc:
            raise HTTPException(422, "Revisa la operación y el destino (1–120 caracteres).") from exc
        return JSONResponse({"ok": True}, headers=private_headers)

    @router.get("/telemetry")
    async def read_telemetry(request: Request):
        # The reader belongs to the event loop. No configuration lock or revision.
        headers = private_headers
        if not telemetry.available(request):
            raise HTTPException(404, "Telemetría no disponible.", headers=headers)
        kinds = request.query_params.getlist("instrument")
        # Preserve the six-panel 7B request limit plus one optional mission view.
        if (len(kinds) > len(telemetry.PANELS) or any(k not in telemetry.PANELS for k in kinds)
                or kinds.count("telemetry-mission") > 1
                or sum(k in telemetry.INSTRUMENTS for k in kinds) > len(telemetry.INSTRUMENTS)):
            raise HTTPException(422, "Instrumento desconocido o lista demasiado larga.", headers=headers)
        snapshot = telemetry.summary(request.app.state.telemetry, kinds, local=telemetry.loopback(request),
                                     mission_text=request.app.state.mission_text_lan,
                                     index=ships.index,
                                     flight=request.query_params.get("flight") == "1",
                                     mining=request.query_params.get("mining") == "1")
        return JSONResponse(snapshot, headers=headers)

    @router.get("/profiles/{profile_id}/screens")
    def screens(profile_id: str, request: Request, response: Response, fleet: bool = False, registry: bool = False):
        # Never hold the configuration lock while fetching public data.
        expanded = fleet and registry and not getattr(app.state, "temporary_cockpit", False)
        index = ships.refresh() if expanded else ships.index
        with service.store.locked():
            if profile_id not in service.profile_ids():
                raise HTTPException(404, "Perfil DECK no encontrado")
            data, status = service.read("mfd")
            selected = next((profile for profile in data["profiles"] if profile["id"] == profile_id), {"screens": []})
            payload = {"ok": True, "profileId": profile_id, "screens": selected["screens"],
                       "initialScreenId": selected.get("initialScreenId"), "status": status,
                       "documentRevision": data["revision"]}
            if telemetry.available(request):
                payload["telemetryAvailable"] = True
            if fleet or payload.get("telemetryAvailable"):
                payload["cockpits"] = installed_cockpits(data["profiles"], index.models)
            if fleet and not getattr(app.state, "temporary_cockpit", False):
                payload["factoryScreens"] = []
                for cabin, stations in factory_cockpits(profile_id, selected["screens"]):
                    payload["cockpits"].append(cabin)
                    payload["factoryScreens"].extend(stations)
                if expanded:
                    # Send one blueprint per role, not hundreds of duplicate widget trees.
                    payload["shipRegistry"] = {
                        "source": index.source, "fetchedAt": ships.stamp,
                        "models": [{"id": code, "name": name, "role": role}
                                   for code, (name, role) in index.models.items()],
                        "layouts": {role: template("base", "Base", role)[1](profile_id, [], set())
                                    for role in ROLES},
                    }
            return respond(response, payload)

    @router.get("/profiles/{profile_id}/screens/{screen_id}")
    def screen(profile_id: str, screen_id: str, response: Response):
        with service.store.locked():
            selected = service.screen(service.read("mfd")[0], profile_id, screen_id)
            if selected is None:
                raise HTTPException(404, "Pantalla MFD no encontrada en este perfil")
            return respond(response, {"ok": True, "screen": selected, "profileId": profile_id})

    @router.put("/profiles/{profile_id}/screens/{screen_id}/layouts/{variant}")
    async def layout(profile_id: str, screen_id: str, variant: str, request: Request, response: Response):
        payload = await local_document(request)
        try:
            result = await asyncio.to_thread(service.save_layout, profile_id, screen_id, variant, payload, request.headers.get("If-Match"))
        except LookupError as exc:
            raise HTTPException(404, str(exc)) from exc
        except BackupError as exc:
            raise HTTPException(503, str(exc)) from exc
        response.headers["ETag"] = result["revision"]
        response.headers["Cache-Control"] = "no-store"
        return result

    @router.get("/widget-types")
    def widget_types():
        return {"ok": True, "types": runtime.registry.catalogue()}

    def widget_response(response, result):
        response.headers["ETag"] = result["revision"]
        response.headers["Cache-Control"] = "no-store"
        return result

    @router.get("/profiles/{profile_id}/screens/{screen_id}/runtime")
    def widget_screen(profile_id: str, screen_id: str, response: Response):
        try:
            return widget_response(response, runtime.snapshot(profile_id, screen_id))
        except LookupError as exc:
            raise HTTPException(404, str(exc)) from exc

    @router.get("/profiles/{profile_id}/screens/{screen_id}/widgets/{widget_id}/data")
    def widget_data(profile_id: str, screen_id: str, widget_id: str, response: Response):
        try:
            return widget_response(response, runtime.read_data(profile_id, screen_id, widget_id))
        except LookupError as exc:
            raise HTTPException(404, str(exc)) from exc

    @router.put("/profiles/{profile_id}/screens/{screen_id}/widgets/{widget_id}/data")
    async def write_widget_data(profile_id: str, screen_id: str, widget_id: str, request: Request, response: Response):
        payload = await local_document(request)
        try:
            result = await asyncio.to_thread(runtime.write_data, profile_id, screen_id, widget_id, payload, request.headers.get("If-Match"))
            return widget_response(response, result)
        except LookupError as exc:
            raise HTTPException(404, str(exc)) from exc
        except BackupError as exc:
            raise HTTPException(503, str(exc)) from exc

    @router.get("/designer/profiles/{profile_id}")
    def read_design(profile_id: str, response: Response):
        try:
            return widget_response(response, designer.snapshot(profile_id))
        except LookupError as exc:
            raise HTTPException(404, str(exc)) from exc

    @router.post("/designer/profiles/{profile_id}/validate")
    async def validate_design(profile_id: str, request: Request, response: Response):
        payload = await local_document(request)
        result = await asyncio.to_thread(designer.plan, profile_id, payload, request.headers.get("If-Match"))
        return widget_response(response, result)

    @router.put("/designer/profiles/{profile_id}")
    async def save_design(profile_id: str, request: Request, response: Response):
        payload = await local_document(request)
        try:
            result = await asyncio.to_thread(designer.save, profile_id, payload, request.headers.get("If-Match"))
            return widget_response(response, result)
        except ConfirmationRequired as exc:
            raise HTTPException(409, str(exc)) from exc
        except BackupError as exc:
            raise HTTPException(503, str(exc)) from exc

    @router.get("/templates")
    def template_catalogue(response: Response):
        return widget_response(response, templates.catalogue())

    async def template_request(template_id, request, operation):
        if template_id not in templates.definitions():
            raise HTTPException(404, "Plantilla MFD desconocida.")
        payload = await local_document(request)
        return await asyncio.to_thread(operation, payload, request.headers.get("If-Match"), template_id)

    @router.post("/templates/{template_id}/preview")
    async def template_preview(template_id: str, request: Request, response: Response):
        result = await template_request(template_id, request, templates.preview)
        return widget_response(response, result)

    @router.put("/templates/{template_id}")
    async def template_install(template_id: str, request: Request, response: Response):
        try:
            result = await template_request(template_id, request, templates.install)
            return widget_response(response, result)
        except TemplateConfirmationRequired as exc:
            raise HTTPException(409, str(exc)) from exc
        except BackupError as exc:
            raise HTTPException(503, str(exc)) from exc

    app.include_router(router)
