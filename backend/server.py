import logging
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")

from fastapi import FastAPI  # noqa: E402
from starlette.middleware.cors import CORSMiddleware  # noqa: E402

from core import client  # noqa: E402
from routes_chat import router as chat_router  # noqa: E402
from routes_config import router as config_router  # noqa: E402
from routes_projects import router as projects_router  # noqa: E402
from seed import seed  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")

app = FastAPI(title="AI Harness")


@app.get("/api/")
async def root():
    return {"message": "AI Harness online"}


app.include_router(config_router)
app.include_router(projects_router)
app.include_router(chat_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    await seed()


@app.on_event("shutdown")
async def shutdown_db_client():
    from processes import stop_all
    await stop_all()
    client.close()
