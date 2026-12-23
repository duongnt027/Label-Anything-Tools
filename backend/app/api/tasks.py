import copy
import json
import os
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.api.jobs import ERROR_IMAGE_TAGS
from app.config import settings
from app.database import get_db
from app.deps import get_current_user, require_roles
from app.models import (
    ANNOTATION_TOOLS,
    Box,
    BoxStatus,
    Image,
    Job,
    JobState,
    Log,
    LogAction,
    LogTargetType,
    MinRoleToAddClass,
    Task,
    TaskAssignee,
    TZ,
    User,
    UserRole,
)
from app.schemas import (
    ClassUpdateIn,
    ExportGoldenOptions,
    ExportOptions,
    MountDirEntry,
    MountTreeOut,
    TaskAssigneesIn,
    TaskCreate,
    TaskOut,
    TaskStatisticsOut,
    TaskStatisticsSection,
    TaskQualityIssue,
    TaskJobStatistics,
    TaskJobUserActivity,
    TaskUserOverview,
    TaskUserJobActivity,
    TaskUpdate,
    TaskUserStatistics,
    TaskEventCount,
    UserOut,
)
from app.api.users import _user_out
from app.services.tasks import (
    apply_task_json_by_filename,
    copy_images_to_golden_pool,
    _rewrite_annotation_paths_for_renames,
    copy_images_to_task,
    discover_mount_annotation_items,
    ensure_storage,
    export_golden_pool_zip,
    export_task_zip,
    extract_task_zip,
    import_task_json,
    link_mount_images_to_task,
    list_mount_folder_images,
    materialize_uploads,
    mount_tree,
    parse_annos_upload,
    resolve_mount_dir,
    storage_path,
    task_enabled_tools,
)
from app.services.jobs import count_job_images, count_task_images, write_log

router = APIRouter(prefix="/api/tasks", tags=["tasks"])

STAT_SECTIONS: list[tuple[str, str, str, set[LogAction]]] = [
    (
        "workings",
        "Workings",
        "Annotate, xem ảnh, chỉnh box và tag",
        {
            LogAction.view_image,
            LogAction.add_box,
            LogAction.edit_box,
            LogAction.delete_box,
            LogAction.edit_image_tag,
            LogAction.edit_box_tag,
        },
    ),
    (
        "workflow",
        "Workflow",
        "Submit, duyệt job, khóa/mở khóa và đổi state",
        {
            LogAction.submit_job,
            LogAction.accept_job,
            LogAction.reject_job,
            LogAction.lock_job,
            LogAction.unlock_job_auto,
            LogAction.unlock_job_manual,
            LogAction.change_job_state,
        },
    ),
    (
        "events",
        "Events",
        "Quản lý task, class, assign và golden pool",
        {
            LogAction.create_task,
            LogAction.delete_task,
            LogAction.add_class,
            LogAction.remove_class,
            LogAction.assign_job,
            LogAction.add_to_golden_pool,
            LogAction.inject_golden_images,
            LogAction.add_user,
            LogAction.remove_user,
        },
    ),
]

ACTIVE_LOG_ACTIONS = {
    LogAction.view_image,
    LogAction.add_box,
    LogAction.edit_box,
    LogAction.delete_box,
    LogAction.edit_image_tag,
    LogAction.edit_box_tag,
    LogAction.submit_job,
    LogAction.lock_job,
}

WORKING_LOG_ACTIONS = STAT_SECTIONS[0][3]

SESSION_GAP_MINUTES = 15
SESSION_MIN_SECONDS = 60
SESSION_MAX_MINUTES = 120


def _folder_from_server_mount(server_folder: str) -> Path:
    try:
        return resolve_mount_dir(server_folder.strip())
    except ValueError:
        raise HTTPException(400, "Đường dẫn mount không hợp lệ")
    except FileNotFoundError:
        raise HTTPException(400, "Thư mục mount không tồn tại")


def _upload_files_from_form(form) -> list[UploadFile]:
    """Collect multipart file parts (works when File() binding misses behind some proxies)."""
    out: list[UploadFile] = []
    if hasattr(form, "getlist"):
        for f in form.getlist("files"):
            if hasattr(f, "read") and getattr(f, "filename", None):
                out.append(f)  # type: ignore[arg-type]
    if not out:
        single = form.get("files")
        if single is not None and hasattr(single, "read") and getattr(single, "filename", None):
            out.append(single)  # type: ignore[arg-type]
    return out


def _task_out(db: Session, task: Task) -> TaskOut:
    jobs = db.query(Job).filter(Job.task_id == task.id).all()
    job_num = len(jobs)
    completed_jobs = sum(1 for j in jobs if j.state == JobState.completed)
    process = round(100.0 * completed_jobs / job_num, 1) if job_num else 0.0
    created = task.created_at.isoformat() if task.created_at else ""
    return TaskOut(
        id=task.id,
        name=task.name,
        job_num=job_num,
        img_num=count_task_images(db, task.id),
        completed_jobs=completed_jobs,
        process=process,
        classes=task.classes or [],
        class_colors={str(k): str(v) for k, v in (task.class_colors or {}).items() if v},
        enabled_tools=task_enabled_tools(task),
        min_role_to_add_class=task.min_role_to_add_class.value,
        golden_per_job=task.golden_per_job,
        chunk_size=task.chunk_size,
        created_at=created,
    )


@router.get("", response_model=list[TaskOut])
def list_tasks(user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    tasks = db.query(Task).order_by(Task.id.asc()).all()
    return [_task_out(db, t) for t in tasks]


@router.get("/mount-tree", response_model=MountTreeOut)
def browse_mount_tree(
    path: str = "",
    user: User = Depends(require_roles("admin")),
):
    del user
    ensure_storage()
    try:
        current, parent, entries = mount_tree(path)
    except ValueError:
        raise HTTPException(400, "Đường dẫn không hợp lệ")
    except FileNotFoundError:
        raise HTTPException(404, "Thư mục không tồn tại")
    return MountTreeOut(
        path=current,
        parent=parent,
        entries=[MountDirEntry(**e) for e in entries],
    )


@router.post("", response_model=TaskOut)
async def create_task(
    chunk_size: int = Form(50),
    name: str | None = Form(None),
    classes: str = Form(""),
    min_role_to_add_class: str = Form("admin"),
    golden_per_job: int = Form(2),
    server_folder: str | None = Form(None),
    files: list[UploadFile] = File(default=[]),
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    ensure_storage()
    sources: list[tuple[str, str]] = []
    annotation_items: list[dict] | None = None

    if server_folder and server_folder.strip():
        folder = _folder_from_server_mount(server_folder)
        sources = list_mount_folder_images(folder)
        if not annotation_items:
            annotation_items = discover_mount_annotation_items(folder)
    elif files:
        for f in files:
            raw_name = (f.filename or "").lower()
            content = await f.read()
            if raw_name.endswith(".zip"):
                try:
                    zip_sources, ann = extract_task_zip(content, user.id)
                except zipfile.BadZipFile:
                    raise HTTPException(400, "File ZIP không hợp lệ")
                except ValueError as ex:
                    raise HTTPException(400, str(ex))
                except json.JSONDecodeError:
                    raise HTTPException(400, "File JSON trong ZIP không hợp lệ")
                sources.extend(zip_sources)
                if ann is not None:
                    annotation_items = ann
            else:
                raise HTTPException(400, "Upload ZIP phải là file .zip")
    else:
        raise HTTPException(400, "Chọn mount folder hoặc upload ZIP")

    if not sources:
        raise HTTPException(400, "Không có ảnh để tạo task")

    if chunk_size < 2:
        raise HTTPException(400, "Chunk size (ảnh / job) phải lớn hơn 1")
    if golden_per_job < 2:
        raise HTTPException(400, "Golden / job phải lớn hơn 1")

    task = Task(
        name=name or "",
        chunk_size=chunk_size,
        classes=[c.strip() for c in classes.split(",") if c.strip()],
        min_role_to_add_class=MinRoleToAddClass(min_role_to_add_class),
        golden_per_job=golden_per_job,
        modifier_id=user.id,
    )
    db.add(task)
    db.flush()
    if not task.name:
        task.name = f"#{task.id}"
    try:
        if server_folder and server_folder.strip():
            link_mount_images_to_task(db, task, sources, user.id, chunk_size)
        else:
            copy_images_to_task(db, task, sources, user.id, chunk_size)
    except FileNotFoundError as ex:
        raise HTTPException(400, f"Không tìm thấy file ảnh: {ex}") from ex
    except ValueError as ex:
        raise HTTPException(400, str(ex)) from ex
    labeled = 0
    if annotation_items:
        db.flush()  # autoflush is off: last chunk's images are still pending
        labeled = apply_task_json_by_filename(db, task, annotation_items, user.id)
    detail = f"Created task with {len(sources)} images"
    if server_folder and server_folder.strip():
        detail += " (mount, no copy)"
    if labeled:
        detail += f", applied labels to {labeled} images from JSON"
    write_log(
        db,
        actor_id=user.id,
        action=LogAction.create_task,
        target_type=LogTargetType.task,
        target_id=task.id,
        detail=detail,
    )
    db.commit()
    db.refresh(task)
    return _task_out(db, task)


@router.get("/{task_id}", response_model=TaskOut)
def get_task(task_id: int, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(404)
    return _task_out(db, task)


@router.patch("/{task_id}", response_model=TaskOut)
def update_task(
    task_id: int,
    body: TaskUpdate,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(404)
    if body.name is not None:
        name = body.name.strip()
        if not name:
            raise HTTPException(400, "Tên task không được trống")
        if len(name) > 255:
            raise HTTPException(400, "Tên task quá dài")
        task.name = name
        task.modifier_id = user.id
    if body.enabled_tools is not None:
        unknown = set(body.enabled_tools) - set(ANNOTATION_TOOLS)
        if unknown:
            raise HTTPException(400, f"Công cụ không hợp lệ: {', '.join(sorted(unknown))}")
        task.enabled_tools = [t for t in ANNOTATION_TOOLS if t in body.enabled_tools]
        task.modifier_id = user.id
    db.commit()
    db.refresh(task)
    return _task_out(db, task)


def _build_section_users(
    by_user: dict[int, dict[str, int]],
    users_map: dict[int, str],
    allowed: set[LogAction],
) -> list[TaskUserStatistics]:
    allowed_values = {a.value for a in allowed}
    out: list[TaskUserStatistics] = []
    for uid, events_map in by_user.items():
        filtered = {a: c for a, c in events_map.items() if a in allowed_values}
        if not filtered:
            continue
        events = [TaskEventCount(action=a, count=c) for a, c in filtered.items()]
        out.append(
            TaskUserStatistics(
                user_id=uid,
                username=users_map.get(uid, f"user#{uid}"),
                events=sorted(events, key=lambda e: (-e.count, e.action)),
            )
        )
    out.sort(key=lambda u: (-sum(e.count for e in u.events), u.username.lower()))
    return out


def _aware(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=TZ)
    return dt


def _estimate_active_seconds(timestamps: list[datetime]) -> int:
    if not timestamps:
        return 0
    ordered = sorted(_aware(t) for t in timestamps)
    gap = timedelta(minutes=SESSION_GAP_MINUTES)
    max_session = timedelta(minutes=SESSION_MAX_MINUTES)
    total = 0.0
    session_start = ordered[0]
    session_last = ordered[0]
    for ts in ordered[1:]:
        if ts - session_last > gap:
            span = min(session_last - session_start, max_session)
            total += max(span.total_seconds(), SESSION_MIN_SECONDS)
            session_start = ts
        session_last = ts
    span = min(session_last - session_start, max_session)
    total += max(span.total_seconds(), SESSION_MIN_SECONDS)
    return int(total)


def _log_job_id(
    log: Log,
    image_job_map: dict[int, int | None],
    box_job_map: dict[int, int | None],
) -> int | None:
    if log.target_type == LogTargetType.job:
        return log.target_id
    if log.target_type == LogTargetType.image:
        return image_job_map.get(log.target_id)
    if log.target_type == LogTargetType.box:
        return box_job_map.get(log.target_id)
    return None


def _job_quality_issues(db: Session, job_id: int) -> list[TaskQualityIssue]:
    issues: list[TaskQualityIssue] = []
    rejected_boxes = (
        db.query(func.count(Box.id))
        .join(Image)
        .filter(Image.job_id == job_id, Box.status == BoxStatus.Rejected)
        .scalar()
        or 0
    )
    if rejected_boxes:
        issues.append(TaskQualityIssue(kind="rejected_box", label="Box bị reject", count=int(rejected_boxes)))

    imgs = db.query(Image.tag).filter(Image.job_id == job_id).all()
    tag_counts: dict[str, int] = {}
    for (tags,) in imgs:
        for tag in tags or []:
            if tag in ERROR_IMAGE_TAGS:
                tag_counts[tag] = tag_counts.get(tag, 0) + 1
    for tag, count in sorted(tag_counts.items()):
        issues.append(TaskQualityIssue(kind="image_tag", label=tag, count=count))
    return issues


def _build_job_statistics(
    db: Session,
    task_id: int,
    jobs: list[Job],
    users_map: dict[int, str],
    logs: list[Log],
    image_job_map: dict[int, int | None],
    box_job_map: dict[int, int | None],
) -> list[TaskJobStatistics]:
    job_ids = {j.id for j in jobs}
    # Per (job_id, user_id): timestamps, event counts, submit/reject
    timestamps: dict[tuple[int, int], list[datetime]] = {}
    events: dict[tuple[int, int], dict[str, int]] = {}
    submit_count: dict[tuple[int, int], int] = {}
    reject_count: dict[tuple[int, int], int] = {}

    for log in logs:
        job_id = _log_job_id(log, image_job_map, box_job_map)
        if job_id not in job_ids:
            continue
        key = (job_id, log.actor_id)
        action = log.action
        if action in ACTIVE_LOG_ACTIONS:
            timestamps.setdefault(key, []).append(log.created_at)
        if action in WORKING_LOG_ACTIONS:
            bucket = events.setdefault(key, {})
            bucket[action.value] = bucket.get(action.value, 0) + 1
        if action == LogAction.submit_job:
            submit_count[key] = submit_count.get(key, 0) + 1
        if action == LogAction.reject_job:
            reject_count[key] = reject_count.get(key, 0) + 1

    out: list[TaskJobStatistics] = []
    for idx, job in enumerate(jobs, start=1):
        assignee_username = users_map.get(job.assignee_id) if job.assignee_id else None
        if job.assignee_id and job.assignee_id not in users_map:
            u = db.get(User, job.assignee_id)
            if u:
                users_map[job.assignee_id] = u.username
                assignee_username = u.username

        job_issues = _job_quality_issues(db, job.id)
        user_ids = {uid for (jid, uid) in timestamps if jid == job.id}
        user_ids.update(uid for (jid, uid) in events if jid == job.id)
        user_ids.update(uid for (jid, uid) in submit_count if jid == job.id)
        user_ids.update(uid for (jid, uid) in reject_count if jid == job.id)
        if job.assignee_id:
            user_ids.add(job.assignee_id)

        users_out: list[TaskJobUserActivity] = []
        for uid in user_ids:
            key = (job.id, uid)
            user_events = [
                TaskEventCount(action=a, count=c)
                for a, c in sorted(events.get(key, {}).items())
            ]
            user_events.sort(key=lambda e: (-e.count, e.action))
            issues = list(job_issues) if uid == job.assignee_id else []
            users_out.append(
                TaskJobUserActivity(
                    user_id=uid,
                    username=users_map.get(uid, f"user#{uid}"),
                    active_seconds=_estimate_active_seconds(timestamps.get(key, [])),
                    events=user_events,
                    issues=issues,
                    submit_count=submit_count.get(key, 0),
                    reject_count=reject_count.get(key, 0),
                )
            )
        users_out.sort(
            key=lambda u: (
                0 if u.user_id == job.assignee_id else 1,
                -u.active_seconds,
                u.username.lower(),
            )
        )

        if not users_out and job.assignee_id:
            users_out.append(
                TaskJobUserActivity(
                    user_id=job.assignee_id,
                    username=assignee_username or f"user#{job.assignee_id}",
                    active_seconds=0,
                    events=[],
                    issues=job_issues,
                    submit_count=0,
                    reject_count=0,
                )
            )

        out.append(
            TaskJobStatistics(
                job_id=job.id,
                task_job_id=idx,
                state=job.state.value,
                assignee_id=job.assignee_id,
                assignee_username=assignee_username,
                img_num=count_job_images(db, job.id),
                users=users_out,
            )
        )

    return out


def _merge_issues(into: dict[tuple[str, str], int], issues: list[TaskQualityIssue]) -> None:
    for issue in issues:
        key = (issue.kind, issue.label)
        into[key] = into.get(key, 0) + issue.count


def _issues_from_map(m: dict[tuple[str, str], int]) -> list[TaskQualityIssue]:
    return [
        TaskQualityIssue(kind=k, label=l, count=c)
        for (k, l), c in sorted(m.items(), key=lambda x: (-x[1], x[0][1]))
    ]


def _build_user_overviews(
    job_stats: list[TaskJobStatistics],
    jobs: list[Job],
) -> list[TaskUserOverview]:
    assignee_counts: dict[int, int] = {}
    for job in jobs:
        if job.assignee_id:
            assignee_counts[job.assignee_id] = assignee_counts.get(job.assignee_id, 0) + 1

    acc: dict[int, dict] = {}

    def ensure(uid: int, username: str) -> dict:
        if uid not in acc:
            acc[uid] = {
                "username": username,
                "active_seconds": 0,
                "issue_map": {},
                "submit_count": 0,
                "reject_count": 0,
                "jobs": [],
            }
        return acc[uid]

    for job_stat in job_stats:
        for u in job_stat.users:
            bucket = ensure(u.user_id, u.username)
            is_assignee = u.user_id == job_stat.assignee_id
            bucket["active_seconds"] += u.active_seconds
            bucket["submit_count"] += u.submit_count
            bucket["reject_count"] += u.reject_count
            _merge_issues(bucket["issue_map"], u.issues)
            bucket["jobs"].append(
                TaskUserJobActivity(
                    job_id=job_stat.job_id,
                    task_job_id=job_stat.task_job_id,
                    state=job_stat.state,
                    active_seconds=u.active_seconds,
                    events=u.events,
                    issues=u.issues,
                    submit_count=u.submit_count,
                    reject_count=u.reject_count,
                    is_assignee=is_assignee,
                )
            )

    out: list[TaskUserOverview] = []
    for uid, bucket in acc.items():
        jobs_list: list[TaskUserJobActivity] = bucket["jobs"]
        jobs_list.sort(key=lambda j: (-j.active_seconds, j.task_job_id))
        out.append(
            TaskUserOverview(
                user_id=uid,
                username=bucket["username"],
                active_seconds=bucket["active_seconds"],
                issues=_issues_from_map(bucket["issue_map"]),
                submit_count=bucket["submit_count"],
                reject_count=bucket["reject_count"],
                assigned_jobs=assignee_counts.get(uid, 0),
                jobs=jobs_list,
            )
        )
    out.sort(key=lambda u: (-u.active_seconds, u.username.lower()))
    return out


@router.get("/{task_id}/statistics", response_model=TaskStatisticsOut)
def task_statistics(
    task_id: int, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)
):
    if not db.get(Task, task_id):
        raise HTTPException(404)

    job_ids = [r[0] for r in db.query(Job.id).filter(Job.task_id == task_id).all()]
    image_ids = [r[0] for r in db.query(Image.id).filter(Image.task_id == task_id).all()]
    box_ids = (
        [r[0] for r in db.query(Box.id).join(Image).filter(Image.task_id == task_id).all()]
        if image_ids
        else []
    )

    scope = [
        and_(Log.target_type == LogTargetType.task, Log.target_id == task_id),
        and_(Log.target_type == LogTargetType.class_, Log.target_id == task_id),
    ]
    if job_ids:
        scope.append(and_(Log.target_type == LogTargetType.job, Log.target_id.in_(job_ids)))
    if image_ids:
        scope.append(and_(Log.target_type == LogTargetType.image, Log.target_id.in_(image_ids)))
    if box_ids:
        scope.append(and_(Log.target_type == LogTargetType.box, Log.target_id.in_(box_ids)))

    rows = (
        db.query(Log.actor_id, Log.action, func.count(Log.id))
        .filter(or_(*scope))
        .group_by(Log.actor_id, Log.action)
        .all()
    )

    by_user: dict[int, dict[str, int]] = {}
    for actor_id, action, count in rows:
        bucket = by_user.setdefault(actor_id, {})
        bucket[action.value] = int(count)

    user_ids = list(by_user.keys())
    users_map = {}
    if user_ids:
        for u in db.query(User).filter(User.id.in_(user_ids)).all():
            users_map[u.id] = u.username

    sections: list[TaskStatisticsSection] = []
    for key, label, description, actions in STAT_SECTIONS:
        section_users = _build_section_users(by_user, users_map, actions)
        if section_users:
            sections.append(
                TaskStatisticsSection(
                    key=key,
                    label=label,
                    description=description,
                    users=section_users,
                )
            )

    jobs = db.query(Job).filter(Job.task_id == task_id).order_by(Job.id.asc()).all()
    image_job_map = {
        i: j for i, j in db.query(Image.id, Image.job_id).filter(Image.task_id == task_id).all()
    }
    box_job_map = {
        b: j
        for b, j in db.query(Box.id, Image.job_id)
        .join(Image)
        .filter(Image.task_id == task_id)
        .all()
    }
    all_logs = db.query(Log).filter(or_(*scope)).order_by(Log.created_at.asc()).all()
    job_stats = _build_job_statistics(
        db, task_id, jobs, users_map, all_logs, image_job_map, box_job_map
    )
    user_overviews = _build_user_overviews(job_stats, jobs)

    return TaskStatisticsOut(sections=sections, users=user_overviews)


@router.delete("/{task_id}")
def delete_task(task_id: int, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(404)
    write_log(
        db,
        actor_id=user.id,
        action=LogAction.delete_task,
        target_type=LogTargetType.task,
        target_id=task.id,
        detail="Deleted task",
    )
    db.delete(task)
    db.commit()
    return {"ok": True}


@router.post("/{task_id}/classes")
def add_class(
    task_id: int,
    class_name: str,
    color: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(404)
    from app.services.tasks import ROLE_RANK, can_add_class

    if not can_add_class(user, task) and user.role != UserRole.admin:
        raise HTTPException(403)
    trimmed = class_name.strip()
    if not trimmed:
        raise HTTPException(400, "Tên class không được trống")
    existing = task.classes or []
    if any(c.lower() == trimmed.lower() for c in existing):
        raise HTTPException(400, "Class trùng tên đã tồn tại")
    task.classes = list(existing) + [trimmed]
    if color and color.strip():
        colors = {str(k): str(v) for k, v in (task.class_colors or {}).items()}
        colors[trimmed] = color.strip()
        task.class_colors = colors
    write_log(
        db,
        actor_id=user.id,
        action=LogAction.add_class,
        target_type=LogTargetType.class_,
        target_id=task.id,
        detail=f"Added class {trimmed}",
    )
    db.commit()
    return {
        "classes": task.classes,
        "class_colors": {str(k): str(v) for k, v in (task.class_colors or {}).items() if v},
    }


@router.delete("/{task_id}/classes/{class_name}")
def remove_class(
    task_id: int,
    class_name: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.models import Box
    from app.services.tasks import can_add_class

    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(404)
    if user.role != UserRole.admin and not can_add_class(user, task):
        raise HTTPException(403)
    target = class_name.lower()
    task.classes = [c for c in (task.classes or []) if c.lower() != target]
    imgs = db.query(Image).filter(Image.task_id == task_id).all()
    img_ids = [i.id for i in imgs]
    if img_ids:
        boxes = db.query(Box).filter(Box.img_id.in_(img_ids)).all()
        for box in boxes:
            if (box.class_ or "").lower() == target:
                db.delete(box)
    write_log(
        db,
        actor_id=user.id,
        action=LogAction.remove_class,
        target_type=LogTargetType.class_,
        target_id=task.id,
        detail=f"Removed class {class_name}",
    )
    db.commit()
    return {"ok": True, "classes": task.classes}


@router.patch("/{task_id}/classes/{class_name}")
def update_class(
    task_id: int,
    class_name: str,
    body: ClassUpdateIn,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    from app.models import Box

    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(404)
    if not body.new_name and not body.color:
        raise HTTPException(400, "Cần new_name hoặc color")

    target_lower = class_name.lower()
    classes = list(task.classes or [])
    match_idx = next((i for i, c in enumerate(classes) if c.lower() == target_lower), None)
    if match_idx is None:
        raise HTTPException(404, "Class không tồn tại")

    old_name = classes[match_idx]
    new_name = old_name
    if body.new_name is not None:
        trimmed = body.new_name.strip()
        if not trimmed:
            raise HTTPException(400, "Tên class không được trống")
        if trimmed.lower() != old_name.lower() and any(
            c.lower() == trimmed.lower() for c in classes
        ):
            raise HTTPException(400, "Class trùng tên đã tồn tại")
        new_name = trimmed
        classes[match_idx] = new_name
        task.classes = classes

    colors = {str(k): str(v) for k, v in (task.class_colors or {}).items()}
    old_color_key = next((k for k in colors if k.lower() == target_lower), None)
    preserved = colors.pop(old_color_key, None) if old_color_key else None

    if body.color is not None:
        color = body.color.strip()
        if not color:
            raise HTTPException(400, "Màu không hợp lệ")
        colors[new_name] = color
    elif preserved is not None:
        colors[new_name] = preserved

    task.class_colors = colors
    task.modifier_id = user.id

    if new_name.lower() != old_name.lower():
        img_ids = [i.id for i in db.query(Image).filter(Image.task_id == task_id).all()]
        if img_ids:
            boxes = db.query(Box).filter(Box.img_id.in_(img_ids)).all()
            for box in boxes:
                if (box.class_ or "").lower() == old_name.lower():
                    box.class_ = new_name

    write_log(
        db,
        actor_id=user.id,
        action=LogAction.add_class,
        target_type=LogTargetType.class_,
        target_id=task.id,
        detail=f"Updated class {old_name} -> {new_name}",
    )
    db.commit()
    return {
        "classes": task.classes,
        "class_colors": task.class_colors or {},
        "renamed_from": old_name,
        "name": new_name,
    }


@router.get("/{task_id}/assignees", response_model=list[UserOut])
def list_task_assignees(
    task_id: int,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if not db.get(Task, task_id):
        raise HTTPException(404)
    rows = (
        db.query(User)
        .join(TaskAssignee, TaskAssignee.user_id == User.id)
        .filter(TaskAssignee.task_id == task_id)
        .order_by(User.username)
        .all()
    )
    return [_user_out(db, u) for u in rows]


@router.put("/{task_id}/assignees", response_model=list[UserOut])
def set_task_assignees(
    task_id: int,
    body: TaskAssigneesIn,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Replace the assignee pool for a task. Users removed are unassigned from jobs."""
    if not db.get(Task, task_id):
        raise HTTPException(404)

    wanted_ids = list(dict.fromkeys(body.user_ids))  # unique, keep order
    if wanted_ids:
        users = (
            db.query(User)
            .filter(
                User.id.in_(wanted_ids),
                User.role.in_([UserRole.annotator, UserRole.reviewer]),
            )
            .all()
        )
        found = {u.id for u in users}
        missing = [i for i in wanted_ids if i not in found]
        if missing:
            raise HTTPException(400, "Chỉ thêm annotator/reviewer hợp lệ vào assignees")
    else:
        found = set()

    existing = db.query(TaskAssignee).filter(TaskAssignee.task_id == task_id).all()
    existing_ids = {r.user_id for r in existing}
    to_remove = existing_ids - found
    to_add = found - existing_ids

    if to_remove:
        # Clear job assignees who are no longer in the pool
        jobs = (
            db.query(Job)
            .filter(Job.task_id == task_id, Job.assignee_id.in_(to_remove))
            .all()
        )
        for job in jobs:
            job.assignee_id = None
            job.modifier_id = admin.id
            if job.locked_by_id in to_remove:
                job.locked_by_id = None
                job.locked_at = None
        db.query(TaskAssignee).filter(
            TaskAssignee.task_id == task_id,
            TaskAssignee.user_id.in_(to_remove),
        ).delete(synchronize_session=False)

    for uid in to_add:
        db.add(TaskAssignee(task_id=task_id, user_id=uid))

    db.commit()
    rows = (
        db.query(User)
        .join(TaskAssignee, TaskAssignee.user_id == User.id)
        .filter(TaskAssignee.task_id == task_id)
        .order_by(User.username)
        .all()
    )
    return [_user_out(db, u) for u in rows]


@router.get("/{task_id}/golden-pool")
def golden_pool(task_id: int, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    imgs = (
        db.query(Image)
        .filter(Image.task_id == task_id, Image.job_id.is_(None), Image.is_golden.is_(True))
        .order_by(Image.id)
        .all()
    )
    from app.services.tasks import image_to_dict

    result = []
    for img in imgs:
        item = image_to_dict(img)
        boxes = list(img.boxes)
        item["box_count"] = len(boxes)
        item["class_count"] = len({(b.class_ or "").strip() for b in boxes if (b.class_ or "").strip()})
        result.append(item)
    return result


@router.delete("/{task_id}/golden-pool/{image_id}")
def delete_golden_image(
    task_id: int,
    image_id: int,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    img = db.get(Image, image_id)
    if not img or img.task_id != task_id or not img.is_golden or img.job_id is not None:
        raise HTTPException(404, "Golden image không tồn tại")
    rel = img.image_source
    db.delete(img)
    db.commit()
    try:
        path = storage_path(rel)
        if path.is_file():
            path.unlink()
    except OSError:
        pass
    return {"ok": True}


@router.post("/{task_id}/golden-pool/export")
def export_golden_pool(
    task_id: int,
    opts: ExportGoldenOptions,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    del user
    if not db.get(Task, task_id):
        raise HTTPException(404)
    data, filename = export_golden_pool_zip(
        db,
        task_id,
        box_visibility=opts.box_visibility,
        include_images=opts.include_images,
        image_ids=opts.image_ids,
    )
    return Response(
        content=data,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/{task_id}/golden-pool/import")
async def import_golden_pool(
    task_id: int,
    request: Request,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    task = db.get(Task, task_id)
    if not task:
        raise HTTPException(404)
    ensure_storage()
    form = await request.form()
    raw_folder = form.get("server_folder")
    server_folder = raw_folder.strip() if isinstance(raw_folder, str) and raw_folder.strip() else None
    upload_files = _upload_files_from_form(form)

    if not server_folder and not upload_files:
        raise HTTPException(400, "Chọn mount folder hoặc upload ZIP")

    sources: list[tuple[str, str]] = []
    annotation_items: list[dict] | None = None

    if server_folder:
        folder = _folder_from_server_mount(server_folder)
        sources = list_mount_folder_images(folder)

    for f in upload_files:
        raw_name = (f.filename or "").lower()
        content = await f.read()
        if raw_name.endswith(".zip"):
            try:
                zip_sources, ann = extract_task_zip(content, user.id)
            except zipfile.BadZipFile:
                raise HTTPException(400, "File ZIP không hợp lệ")
            except ValueError as ex:
                raise HTTPException(400, str(ex))
            except json.JSONDecodeError:
                raise HTTPException(400, "File JSON trong ZIP không hợp lệ")
            sources.extend(zip_sources)
            if ann is not None:
                annotation_items = ann
        else:
            batch = await materialize_uploads([f], user.id)
            sources.extend(batch)

    if not sources:
        if server_folder:
            raise HTTPException(
                400,
                "Thư mục mount không có ảnh (chọn thư mục có file ảnh ngay trong folder, không chỉ thư mục con)",
            )
        raise HTTPException(
            400,
            "ZIP không có ảnh hợp lệ — cùng cấu trúc khi tạo task: một thư mục ảnh (cấp 1), tùy chọn một annos.json",
        )

    count, golden_lookup, rename_map = copy_images_to_golden_pool(db, task, sources, user.id)
    labeled = 0
    if annotation_items:
        annos = copy.deepcopy(annotation_items)
        _rewrite_annotation_paths_for_renames(annos, rename_map)
        labeled = apply_task_json_by_filename(
            db,
            task,
            annos,
            user.id,
            image_lookup=golden_lookup,
        )
    detail = f"Imported {count} golden images"
    if labeled:
        detail += f", applied labels on {labeled} images from JSON"
    write_log(
        db,
        actor_id=user.id,
        action=LogAction.add_to_golden_pool,
        target_type=LogTargetType.task,
        target_id=task.id,
        detail=detail,
    )
    db.commit()
    return {"imported": count, "labeled": labeled}


@router.post("/{task_id}/export")
def export_task(
    task_id: int,
    opts: ExportOptions,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    del user
    if not db.get(Task, task_id):
        raise HTTPException(404)
    data, filename = export_task_zip(
        db,
        task_id,
        box_visibility=opts.box_visibility,
        include_images=opts.include_images,
        include_rejected=opts.include_rejected,
        job_ids=opts.job_ids,
        include_skipped=opts.include_skipped,
    )
    return Response(
        content=data,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/{task_id}/import")
async def import_task(
    task_id: int,
    file: UploadFile = File(...),
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if not db.get(Task, task_id):
        raise HTTPException(404)
    raw = await file.read()
    try:
        items = parse_annos_upload(raw, file.filename or "annos.json")
    except zipfile.BadZipFile:
        raise HTTPException(400, "File ZIP không hợp lệ")
    except ValueError as ex:
        raise HTTPException(400, str(ex))
    except json.JSONDecodeError:
        raise HTTPException(400, "annos.json không hợp lệ")
    count = import_task_json(db, task_id, items, user.id)
    db.commit()
    total = len(items)
    skipped = total - count
    if total and count == 0:
        raise HTTPException(
            400,
            f"Không khớp ảnh nào (0/{total}). Kiểm tra trường path/filename trong JSON trùng tên file ảnh trên task.",
        )
    return {"updated": count, "total": total, "skipped": skipped}
