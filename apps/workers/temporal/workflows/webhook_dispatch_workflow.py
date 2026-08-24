import sys
from pathlib import Path

# Add apps/api to path if needed
api_path = str(Path(__file__).resolve().parents[4] / "apps" / "api")
if api_path not in sys.path:
    sys.path.insert(0, api_path)

from app.workflows.webhook_dispatch_workflow import *
