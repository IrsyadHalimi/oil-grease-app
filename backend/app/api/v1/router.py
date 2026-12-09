from fastapi import APIRouter

from app.api.v1.endpoints import analytics, auth, masters, rbac, transactions

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(rbac.router)
api_router.include_router(masters.router)
api_router.include_router(transactions.router)
api_router.include_router(analytics.router)
