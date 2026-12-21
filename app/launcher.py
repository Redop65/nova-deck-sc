"""Windows console only. Send fixed mode codes to start.bat, never user text."""
from app import updates
from app.version import APP_VERSION

MODES = {"0": 0, "1": 11, "2": 12, "3": 13, "4": 14}


def menu():
    while True:
        print(f"""
  NOVA DECK // SC                         v{APP_VERSION}
  ---------------------------------------------------------
  [1] NORMAL   Panel de control sin telemetría
  [2] LIVE     Telemetría del juego en solo lectura
  [3] DEMO     Instrumentos simulados y perfiles temporales
  [4] TEST     Probar el panel sin enviar acciones

  [5] Buscar actualizaciones en GitHub
  [0] Salir
  ---------------------------------------------------------
  LIVE, DEMO y TEST bloquean teclado y OBS. Solo red privada.
""")
        try:
            choice = input("  Selecciona una opción y pulsa Enter: ").strip()
            if choice in MODES:
                return MODES[choice]
            if choice == "5":
                if updates.run_check():
                    return 0
            else:
                print("Elige un número del 0 al 5.")
        except (EOFError, KeyboardInterrupt):
            return 0


if __name__ == "__main__":
    raise SystemExit(menu())
