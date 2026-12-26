from typing import Optional
from uuid import UUID
from fastapi import APIRouter, Depends, FastAPI
from pydantic import BaseModel

app = FastAPI()
router = APIRouter(prefix="/v1/tasks")


class CreateTask(BaseModel):
    title: str
    priority: int
    notes: Optional[str] = None


@router.get("/{task_id}")
async def get_task(task_id: UUID, include_logs: bool = False, user = Depends(get_current_user)):
    return {"id": str(task_id)}


@router.post("/")
async def create_task(payload: CreateTask, user = Depends(get_current_user)):
    return payload
