# Compilar el instalador x64

Usa un clon limpio, con Git, Python 3.12.10 x64 **con Tcl/Tk** y el índice revisado. El compilador copia Tkinter, sus DLL y bibliotecas de esa instalación al runtime integrado para la ventana LIVE. No agregues JSON privados ni binarios de compilación al repositorio. Ejecuta desde la raíz. Para esta versión se usaron:

- Inno Setup 7.1.1 x64 en modo portátil en `.nova-build/compiler` (ISCC.exe), instalador SHA-256 `8a5a6711c3766a6e5fb74f280ba0e3551e719ce94538d901fdbd1f8f9920b3f0`.
- Python 3.12.10 embeddable x64 de python.org extraído en `.nova-build/runtime`, ZIP SHA-256 `4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3`. Verifica la firma del ejecutable y del compilador. Usa una carpeta de compilación nueva para cada versión.

```powershell
py -3.12 -m pip install --only-binary=:all: --no-compile --target .nova-build/runtime/libs -r requirements.txt -r requirements-telemetry.txt
py -3.12 -B windows/build.py --smoke
py -3.12 -B windows/build.py
Get-FileHash dist/NOVA-Deck-SC-*-win64.exe
```

El script exporta desde el índice solo las rutas de la lista de distribución y toma las tres plantillas desde HEAD. No modifica los perfiles del árbol de trabajo. Los documentos y scripts del lector 7A/7B se incluyen con los avisos y la licencia correspondiente. Los esquemas de Cloud Imperium Games se usan sin cambios funcionales. NOVA añade el cliente local, la selección de campos, las proyecciones y la interfaz propia.

Prueba únicamente `Smoke-NOVA.exe` con `/DIR="ruta temporal nueva"`: omite accesos directos y registro. Comprueba `start.bat --check`, `runtime\python.exe -B -m tools.check_telemetry`, la conservación de configuraciones sintéticas al reinstalar y el acceso manual a actualizaciones. No distribuyas el ejecutable Smoke.

Para comprobar la ventana de la instalación de prueba ejecuta su `runtime\python.exe -B -X utf8 C:\ruta\al\repo\windows\check_live.py`. Usa una ventana oculta, un servicio de prueba en loopback y una entrada temporal de nombre aleatorio en Credenciales de Windows, que elimina al terminar. No usa las credenciales de NOVA.

Para publicar, cambia la versión en `app/version.py` y usa una etiqueta estable `vX.Y.Z` con el archivo `NOVA-Deck-SC-X.Y.Z-win64.exe`. Espera a que GitHub muestre el digest SHA-256 correcto antes de anunciar la versión. El actualizador nunca elige un archivo por posición ni usa URLs arbitrarias del JSON.
