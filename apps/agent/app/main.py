from fastapi import FastAPI

app = FastAPI(title="DevOrbyx Agent", version="0.1.0")


@app.get("/")
async def health() -> dict:
    return {"status": "ok", "service": "agent"}