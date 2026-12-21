"""Opt-in Windows integration smoke: synthetic loopback, hidden UI, disposable vault entry.

Run with the staged runtime from an installed smoke build, not the pytest process.
"""
import asyncio
import secrets
from unittest.mock import patch
import uuid

from app import telemetry_dialog as ui
from app.services.telemetry_login import WindowsVault, probe
from NOVA_7A.nova7a.demo import start


async def wait(dialog):
    async with asyncio.timeout(9):
        while dialog.busy:
            dialog.root.update()
            await asyncio.sleep(.025)


async def run():
    key = secrets.token_urlsafe(24)
    vault = WindowsVault()
    vault.target = "NOVA-DECK-SC/Smoke-" + uuid.uuid4().hex
    assert vault.read() is None
    server, port = await start(key)
    root = None

    def show():
        nonlocal root
        root = ui.window()
        root.withdraw()
        dialog = ui.Dialog(root, vault, lambda phrase: probe(phrase, port=port))
        assert dialog.status.cget("wraplength") > 200
        return dialog

    try:
        d = show()
        assert not d.remember.get() and d.entry.cget("show")
        with patch.object(root, "clipboard_get", return_value=" \t" + key + "\r\n"):
            d.paste()
        assert d.value.get() == key
        d.visible.set(True)
        d.reveal()
        assert not d.entry.cget("show")
        d.remember.set(True)
        d.submit(False)
        await wait(d)
        assert d.status.cget("text") == ui.MESSAGES["OK"] and d.entry.cget("show")
        assert vault.read() is None
        d.submit(True)
        async with asyncio.timeout(9):
            while not d.result:
                root.update()
                await asyncio.sleep(.025)
        root = None
        assert vault.read() == key
        d = show()
        assert d.saved == key and d.value.get() == ""
        d.value.set("invalid-test-value")
        d.remember.set(True)
        d.submit(True)
        await wait(d)
        assert d.status.cget("text") == ui.MESSAGES["AUTH"]
        assert vault.read() == key and not d.result
        d.value.set("")
        d.submit(False)
        await wait(d)
        assert d.status.cget("text") == ui.MESSAGES["OK"]
        with patch.object(ui.messagebox, "askyesno", return_value=True):
            d.forget()
        assert vault.read() is None and not d.saved
        d.close()
        root = None
    finally:
        vault.forget()
        await server.stop(0)
        if root:
            root.destroy()
    print("OK: Windows dialog, local gRPC, retry, vault save/read/delete. No real profiles.")


if __name__ == "__main__":
    asyncio.run(run())
