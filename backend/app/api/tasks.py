import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import func, select

from app.api.deps import ClientIp, require
from app.clock import utcnow
from app.db import Db
from app.errors import not_found
from app.models import OperatorTask, User
from app.schemas.common import Page, PagingDep
from app.schemas.pets import TaskOut
from app.schemas.users import UserOut
from app.services import audit
from app.services.permissions import Permission

router = APIRouter(prefix="/api/tasks", tags=["tasks"])

Staff = Annotated[User, Depends(require(Permission.RECORDS_MANAGE))]


def _out(task: OperatorTask) -> TaskOut:
    owner = task.pet.owner.user
    done_by = task.completed_by
    return TaskOut(
        id=task.id,
        type=task.type,
        pet_id=task.pet_id,
        pet_name=task.pet.name,
        owner_name=f"{owner.first_name} {owner.last_name}",
        changes=task.details.get("changes", []),
        created_at=task.created_at,
        completed_at=task.completed_at,
        completed_by=UserOut.model_validate(done_by) if done_by else None,
    )


@router.get("")
async def list_tasks(db: Db, _: Staff, page: PagingDep, completed: bool = False) -> Page[TaskOut]:
    finished = OperatorTask.completed_at
    condition = finished.is_not(None) if completed else finished.is_(None)
    total = await db.scalar(select(func.count()).select_from(OperatorTask).where(condition)) or 0
    order = finished.desc() if completed else OperatorTask.created_at
    rows = await db.scalars(
        select(OperatorTask)
        .where(condition)
        .order_by(order, OperatorTask.id)
        .limit(page.limit)
        .offset(page.offset)
    )
    return Page(items=[_out(task) for task in rows], total=total)


@router.post("/{task_id}/complete")
async def complete_task(task_id: uuid.UUID, db: Db, user: Staff, ip: ClientIp) -> TaskOut:
    """Idempotent: the first person to finish the task stays recorded."""
    task = await db.scalar(
        select(OperatorTask).where(OperatorTask.id == task_id).with_for_update(of=OperatorTask)
    )
    if task is None:
        raise not_found()
    if task.completed_at is None:
        task.completed_at = utcnow()
        task.completed_by = user
        details = {"task_id": str(task.id), "pet_id": str(task.pet_id)}
        audit.record(db, "task.completed", actor_id=user.id, ip=ip, details=details)
        await db.commit()
    return _out(task)
