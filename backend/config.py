import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

# On Railway, the volume path comes from DATA_DIR or from the variable Railway sets itself.
# On your computer neither exists, so it falls back to the local "data" folder.
DATA_DIR = Path(os.getenv("DATA_DIR") or os.getenv("RAILWAY_VOLUME_MOUNT_PATH") or "data")
DATA_DIR.mkdir(parents=True, exist_ok=True)

print(f"[config] data directory: {DATA_DIR.resolve()}")