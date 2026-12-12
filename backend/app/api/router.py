from fastapi import APIRouter

from app.api.routes import admin, admin_ai, auth, cart, catalog, orders, payments, users, voice

api_router = APIRouter(prefix="/api")
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(catalog.router)
api_router.include_router(cart.router)
api_router.include_router(orders.router)
api_router.include_router(payments.router)
api_router.include_router(voice.router)
api_router.include_router(admin.router)
api_router.include_router(admin_ai.router)
