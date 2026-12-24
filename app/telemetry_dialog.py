"""Local Windows dialog. Loaded only for LIVE, before starting FastAPI."""
import os
from pathlib import Path
from queue import Empty, SimpleQueue
import sys
from threading import Thread
import tkinter as tk
from tkinter import messagebox

from app.services.telemetry_login import MESSAGES, WindowsVault, normalize, probe

BG, PANEL, TEXT = "#07121b", "#102533", "#eef8fb"
CYAN, MUTED, AMBER = "#62e0ef", "#aec7d2", "#ffcb78"


def _check(checker, key, results):
    # No Tk calls or references in this worker. Never print gRPC exception details.
    try:
        result = checker(key)
    except Exception:
        result = "ERROR"
    results.put(result)


class Dialog:
    def __init__(self, root, vault, checker=probe):
        self.root, self.vault, self.checker = root, vault, checker
        self.result = self.saved = None
        self.busy = False
        self.controls = []
        self.remember = tk.BooleanVar(root)
        self.visible = tk.BooleanVar(root)
        root.title("NOVA DECK // SC   ·   Telemetría LIVE")
        root.configure(bg=BG)
        root.resizable(False, False)
        root.protocol("WM_DELETE_WINDOW", self.close)
        root.bind("<Escape>", lambda _: self.close())
        root.bind("<FocusOut>", lambda event: self.mask() if event.widget is root else None)
        frame = tk.Frame(root, bg=BG, padx=26, pady=22)
        frame.pack(fill="both", expand=True)
        frame.columnconfigure(0, weight=1)

        def label(parent, text, color=MUTED, size=10, weight="normal", **kw):
            return tk.Label(parent, text=text, bg=BG, fg=color, font=("Segoe UI", size, weight),
                            anchor="w", justify="left", **kw)

        def button(parent, text, command, primary=False):
            b = tk.Button(parent, text=text, command=command, bg=CYAN if primary else PANEL,
                          fg=BG if primary else TEXT, activebackground=CYAN, activeforeground=BG,
                          relief="flat", cursor="hand2", font=("Segoe UI", 10, "bold"), padx=14, pady=7)
            self.controls.append(b)
            return b

        def toggle(parent, text, variable, command=None):
            b = tk.Checkbutton(parent, text=text, variable=variable, command=command, selectcolor=PANEL,
                               bg=BG, fg=TEXT, activebackground=BG, activeforeground=CYAN,
                               font=("Segoe UI", 10), cursor="hand2")
            self.controls.append(b)
            return b

        label(frame, "NOVA DECK   //   LIVE      ·      TELEMETRÍA DE SOLO LECTURA", CYAN, 10, "bold").grid(sticky="ew")
        label(frame, "Conectar telemetría", TEXT, 19, "bold").grid(sticky="ew", pady=(5, 0))
        label(frame, "Usa la Game Telemetry Passphrase del juego, no tu contraseña RSI.").grid(sticky="ew")
        bar = tk.Frame(frame, bg=BG)
        bar.grid(sticky="ew", pady=(16, 7))
        self.origin = label(bar, "Frase de esta sesión", CYAN, 10, "bold")
        self.origin.pack(side="left")
        self.remove = button(bar, "Olvidar clave", self.forget)
        row = tk.Frame(frame, bg=BG)
        row.grid(sticky="ew")
        self.entry = tk.Entry(row, font=("Consolas", 13), bg=PANEL, fg=TEXT, show="●", width=38,
                              insertbackground=CYAN, highlightthickness=1, highlightcolor=CYAN,
                              highlightbackground="#335366", relief="flat", exportselection=False)
        self.entry.pack(side="left", fill="x", expand=True, ipady=8)
        self.entry.bind("<Return>", lambda _: self.submit(True))
        self.controls.append(self.entry)
        self.entry.bind("<<Paste>>", self.paste)
        self.entry.bind("<<Copy>>", lambda _: "break")
        self.entry.bind("<<Cut>>", lambda _: "break")
        self.value = tk.StringVar(root)
        self.entry.configure(textvariable=self.value)
        self.value.trace_add("write", self.edited)
        button(row, "Pegar", self.paste).pack(side="right", padx=(8, 0))
        options = tk.Frame(frame, bg=BG)
        options.grid(sticky="ew", pady=(7, 0))
        toggle(options, "Mostrar frase", self.visible, self.reveal).pack(side="left")
        self.save = toggle(options, "Recordar en este equipo", self.remember)
        self.save.pack(side="right")
        label(frame, "Opcional: se guarda en Credenciales de Windows al conectar.").grid(sticky="ew")
        self.status = label(frame, "", TEXT, 10, "normal", height=3)
        self.status.grid(sticky="ew", pady=(8, 7))
        footer = tk.Frame(frame, bg=BG)
        footer.grid(sticky="ew")
        button(footer, "Cancelar", self.close).pack(side="left")
        button(footer, "Conectar", lambda: self.submit(True), True).pack(side="right")
        button(footer, "Probar conexión", lambda: self.submit(False)).pack(side="right", padx=9)
        root.update_idletasks()
        self.status.configure(wraplength=frame.winfo_reqwidth() - 58, width=1)
        self.saved_error = False
        try:
            self.saved = vault.read()
        except OSError:
            self.saved_error = True
        self.edited()
        root.update_idletasks()
        width, height = root.winfo_reqwidth(), root.winfo_reqheight()
        root.geometry(f"+{max(0,(root.winfo_screenwidth()-width)//2)}+{max(0,(root.winfo_screenheight()-height)//2)}")
        self.entry.focus_set()

    def notify(self, text, color=AMBER):
        self.status.configure(text=text, fg=color)

    def edited(self, *_):
        if self.busy:
            return
        using = bool(self.saved and not self.value.get())
        if (self.saved or self.saved_error) and not self.remove.winfo_manager():
            self.remove.pack(side="right")
        self.origin.configure(text="Usando clave guardada en Windows" if using else "Frase de esta sesión")
        self.save.configure(state="disabled" if using else "normal")
        if using:
            self.remember.set(False)
            self.notify("Pulsa Conectar para usarla o introduce una nueva para cambiarla.", MUTED)
        elif self.saved_error:
            self.notify("No se pudo leer la clave en Windows. Puedes conectar sin guardarla.")
        elif self.saved:
            self.notify("Marca Recordar para reemplazar la guardada. Si no, se conserva la anterior.", MUTED)
        else:
            self.notify("Pendiente de conexión  ·  Abre Star Citizen y activa Game Telemetry.", MUTED)

    def reveal(self):
        self.entry.configure(show="" if self.visible.get() else "●")

    def mask(self):
        self.visible.set(False)
        self.reveal()

    def paste(self, event=None):
        if self.busy:
            return "break"
        try:
            text = self.root.clipboard_get()
        except tk.TclError:
            self.notify("No hay texto disponible en el portapapeles.")
            return "break"
        self.mask()
        try:
            clean = normalize(text)
        except ValueError as error:
            self.value.set(text)
            self.notify(str(error))
        else:
            self.value.set(clean)
            if text != clean:
                self.notify("Se quitaron espacios o caracteres invisibles en los extremos.", CYAN)
        self.entry.icursor("end")
        return "break"

    def forget(self):
        if self.busy or not messagebox.askyesno("NOVA DECK", "¿Eliminar la clave guardada en Windows?",
                                                parent=self.root):
            return
        try:
            self.vault.forget()
        except OSError:
            self.notify("Windows no pudo borrar la clave. Revisa el Administrador de credenciales.")
            return
        self.saved, self.saved_error = None, False
        self.remove.pack_forget()
        self.remember.set(False)
        self.value.set("")
        self.notify("Clave eliminada de Windows.", CYAN)

    def submit(self, connect):
        if self.busy:
            return
        self.mask()
        raw = self.value.get() or self.saved or ""
        try:
            key = normalize(raw)
        except ValueError as error:
            self.notify(str(error))
            return
        if raw != key and self.value.get():
            self.value.set(key)
        self.busy = True
        for widget in self.controls:
            widget.configure(state="disabled")
        self.notify("Comprobando la lectura del juego en este PC…", CYAN)
        results = SimpleQueue()
        Thread(target=_check, args=(self.checker, key, results), daemon=True).start()

        def poll():
            try:
                code = results.get_nowait()
            except Empty:
                self.poll_id = self.root.after(75, poll)
                return
            self.busy = False
            for widget in self.controls:
                widget.configure(state="normal")
            self.edited()
            self.notify(MESSAGES.get(code, MESSAGES["ERROR"]), CYAN if code == "OK" else AMBER)
            if code != "OK" or not connect:
                return
            if self.remember.get() and self.value.get():
                try:
                    self.vault.save(key)
                except OSError:
                    self.notify("Windows no pudo guardar la clave. Desmarca Recordar para conectar sin guardarla.")
                    return
            self.result = key
            self.close()

        self.poll_id = self.root.after(75, poll)

    def close(self):
        if self.busy and hasattr(self, "poll_id"):
            self.root.after_cancel(self.poll_id)
        self.busy = True
        self.value.set("")
        self.saved = None
        self.root.destroy()


def window():
    runtime = Path(sys.executable).parent
    if (runtime / "python312._pth").is_file():
        os.environ["TCL_LIBRARY"] = str(runtime / "tcl" / "tcl8.6")
        os.environ["TK_LIBRARY"] = str(runtime / "tcl" / "tk8.6")
    # Do not load per-user Tk startup scripts in a credential prompt.
    class LoginWindow(tk.Tk):
        def readprofile(self, *args):
            pass

    return LoginWindow()


def prompt():
    root = window()
    try:
        dialog = Dialog(root, WindowsVault())
        root.mainloop()
        return dialog.result
    finally:
        try:
            root.destroy()
        except tk.TclError:
            pass
