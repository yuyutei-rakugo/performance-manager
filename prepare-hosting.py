from pathlib import Path
import shutil
root = Path(__file__).resolve().parent
public = root / 'public'
public.mkdir(exist_ok=True)
for retired in ('history-data.json', 'schedule-photo.json'):
    (public / retired).unlink(missing_ok=True)
files = ['index.html', 'style.css', 'app.js', 'quotes.js', 'cloud.js', 'cloud-config.json', 'connect.html', 'history.html', 'history-editor.js', 'rehearsals.html', 'rehearsals.js', 'rehearsal-model.js', 'schedule-ui.css', 'rakugo-theme.css', 'records.css', 'logo.jpg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest', 'install.js', 'sw.js', 'record-transfer.js', 'categories.js', 'schedule-import.js', 'schedule-bootstrap.js', 'pin-cloud.js', 'admin.html', 'admin.js', 'app-icon-192.png', 'app-icon-512.png']
files.extend(['rakugo_02.png', 'rakugo_03.png', 'rakugo_05.png', 'rakugo_18.png', 'stamp1.png', 'stamp2.png', 'stamp3.png'])
for name in files:
    shutil.copy2(root / name, public / name)
print(f'Prepared {len(files)} public application files')
