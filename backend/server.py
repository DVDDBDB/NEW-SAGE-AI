"""SAGE backend entrypoint. One FastAPI app, one MongoDB, shared by mobile,
web and admin. All routes are under /api."""
import logging

from fastapi import APIRouter, FastAPI
from starlette.middleware.cors import CORSMiddleware

import scheduler
from db import close, ensure_indexes
from seed import run_all

logging.basicConfig(level=logging.INFO,
                    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger("sage")

app = FastAPI(title="Sage API")

api_router = APIRouter(prefix="/api")


@api_router.get("/")
async def root():
    return {"service": "sage", "status": "ok"}


@api_router.get("/health")
async def health():
    return {"status": "ok"}


# Mount feature routers
from routes_admin import router as admin_router  # noqa: E402
from routes_ai import router as ai_router  # noqa: E402
from routes_auth import router as auth_router  # noqa: E402
from routes_briefing import router as briefing_router  # noqa: E402
from routes_content import router as content_router  # noqa: E402
from routes_legal import router as legal_router  # noqa: E402
from routes_misc import router as misc_router  # noqa: E402
from routes_push import router as push_router  # noqa: E402
from routes_social import router as social_router  # noqa: E402

for r in (auth_router, content_router, ai_router, misc_router, social_router, push_router, briefing_router, admin_router, legal_router):
    api_router.include_router(r)

app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def on_startup():
    await ensure_indexes()
    await run_all()
    scheduler.start()
    try:
        import storage
        from fastapi.concurrency import run_in_threadpool
        if storage.is_configured():
            await run_in_threadpool(storage.init_storage)
            logger.info("Object storage initialized")
    except Exception as e:  # noqa
        logger.warning("Object storage init skipped: %s", e)
    logger.info("Sage backend started")


@app.on_event("shutdown")
async def on_shutdown():
    scheduler.stop()
    close()
