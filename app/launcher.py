"""Windows console only. Send fixed mode codes to start.bat, never user text."""
from app import updates
from app.version import APP_VERSION

MODES = {"0": 0, "1": 11, "2": 12, "3": 13, "4": 14, "6": 16, "7": 17}


def menu():
    while True:
        print(f"""
  NOVA DECK // SC                         v{APP_VERSION}
  ---------------------------------------------------------
  [1] NORMAL   Panel de control sin telemetría
  [2] LIVE     Controles normales + telemetría de solo lectura
  [3] DEMO     Instrumentos simulados y perfiles temporales
  [4] TEST     Probar el panel sin enviar acciones

  [5] Buscar actualizaciones en GitHub
  [6] DEMO Quantum  Puente 3D con salto simulado
  [7] Activar UEX para esta sesión y volver al menú (NORMAL o LIVE)
  [0] Salir
  ---------------------------------------------------------
  NORMAL y LIVE permiten teclado y OBS. Solo red privada.
  DEMO y TEST bloquean las salidas reales.
""")
        try:
            choice = input("  Selecciona una opción y pulsa Enter: ").strip()
            if choice in MODES:
                return MODES[choice]
            if choice == "5":
                if updates.run_check():
                    return 0
            else:
                print("Elige un número del 0 al 7.")
        except (EOFError, KeyboardInterrupt):
            return 0


if __name__ == "__main__":
    raise SystemExit(menu())
