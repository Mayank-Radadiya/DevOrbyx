import os
from fastapi import FastAPI, HTTPException
import redis.asyncio as aioredis

app = FastAPI(title="DevOrbyx Agent", version="0.1.0")

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}


@app.get("/health/redis")
async def health_redis() -> dict:
    try:
        client = aioredis.from_url(REDIS_URL)
        pong = await client.ping()
        await client.aclose()
        return {"status": "ok", "redis": pong}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))