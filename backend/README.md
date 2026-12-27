# Twiggy Genie — Python FastAPI + MCP Backend

This directory provides the Python FastAPI + SQLite + MCP companion backend sharing the same `data/twiggy_genie.sqlite` schema used by the live Node/Express preview server.

## Run locally

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload --port 8000
```

Set `GEMINI_API_KEY` in your environment before calling Gemini AI endpoints.
