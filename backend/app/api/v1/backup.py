import os
import re
import sqlite3
import tempfile
from datetime import datetime
from typing import List, Optional, Tuple
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Query, Response
from pydantic import BaseModel
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from backend.app.core.database import Base, engine, get_db
from backend.app.models.user import User
from backend.app.models.settings import SystemSettings
from backend.app.models.category import Category
from backend.app.models.route import Route
from backend.app.models.supplier import Supplier
from backend.app.models.shop import Shop
from backend.app.models.product import Product
from backend.app.models.purchase import PurchaseOrder, PurchaseItem
from backend.app.models.invoice import Invoice, InvoiceItem
from backend.app.models.ledger import LedgerEntry
from backend.app.models.backup import SystemBackup
from backend.app.api.deps import get_current_admin

router = APIRouter()

BACKUP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../../backups"))
DB_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../../mybilling.db"))

# Ordered parent-to-child for FK integrity during export/import
DOMAIN_MODELS = [
    User,
    SystemSettings,
    Category,
    Route,
    Supplier,
    Shop,
    Product,
    PurchaseOrder,
    PurchaseItem,
    Invoice,
    InvoiceItem,
    LedgerEntry,
]
REQUIRED_TABLES = {"users", "products", "shops", "invoices"}
SAFE_FILENAME_RE = re.compile(r"^[A-Za-z0-9._-]+\.(db|sqlite|sqlite3)$")


class BackupInfo(BaseModel):
    filename: str
    size_bytes: int
    size_kb: float
    created_at: str
    is_auto_snapshot: bool = False


_BACKUP_TABLE_READY = False

def _ensure_backup_table() -> None:
    global _BACKUP_TABLE_READY
    if not _BACKUP_TABLE_READY:
        SystemBackup.__table__.create(bind=engine, checkfirst=True)
        _BACKUP_TABLE_READY = True

def _is_sqlite() -> bool:
    return str(engine.url).startswith("sqlite")


def _try_write_local_backup(filename: str, raw_bytes: bytes) -> None:
    """Persist local copy only when running outside read-only serverless environments."""
    if not _is_sqlite():
        return
    try:
        os.makedirs(BACKUP_DIR, exist_ok=True)
        with open(os.path.join(BACKUP_DIR, filename), "wb") as f:
            f.write(raw_bytes)
    except OSError:
        pass


def _validate_filename(filename: str) -> str:
    clean = os.path.basename(filename.strip())
    if not clean or clean != filename.strip() or not SAFE_FILENAME_RE.match(clean):
        raise HTTPException(status_code=400, detail="Invalid backup filename.")
    return clean


def _validate_sqlite_bytes(raw_bytes: bytes) -> Tuple[str, set]:
    """Write bytes to temp file, verify SQLite header, PRAGMA integrity_check, and MyBilling tables."""
    if not raw_bytes or len(raw_bytes) < 100 or not raw_bytes.startswith(b"SQLite format 3\x00"):
        raise HTTPException(status_code=400, detail="Invalid backup file: not a valid SQLite (.db) database.")

    fd, tmp_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    try:
        with open(tmp_path, "wb") as f:
            f.write(raw_bytes)
        conn = sqlite3.connect(tmp_path)
        try:
            cur = conn.cursor()
            cur.execute("PRAGMA integrity_check;")
            res = cur.fetchone()
            if not res or res[0] != "ok":
                raise HTTPException(status_code=400, detail="Backup file failed SQLite integrity check.")
            cur.execute("SELECT name FROM sqlite_master WHERE type='table';")
            tables = {row[0] for row in cur.fetchall()}
            missing = REQUIRED_TABLES - tables
            if missing:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid MyBilling backup file: missing required tables ({', '.join(sorted(missing))}).",
                )
            return tmp_path, tables
        finally:
            conn.close()
    except HTTPException:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        raise
    except Exception as e:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        raise HTTPException(status_code=400, detail=f"Failed to validate backup file: {str(e)}")


def _export_db_to_sqlite_bytes(db: Session) -> bytes:
    """Create a portable, verified SQLite .db snapshot from either SQLite or Supabase PostgreSQL."""
    fd, tmp_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    try:
        if _is_sqlite() and os.path.exists(DB_PATH):
            src = sqlite3.connect(DB_PATH)
            dst = sqlite3.connect(tmp_path)
            try:
                with dst:
                    src.backup(dst, pages=100)
            finally:
                dst.close()
                src.close()
        else:
            tmp_engine = create_engine(f"sqlite:///{tmp_path}", connect_args={"check_same_thread": False})
            try:
                tables = [m.__table__ for m in DOMAIN_MODELS]
                Base.metadata.create_all(bind=tmp_engine, tables=tables)
                with tmp_engine.begin() as dst_conn:
                    for model in DOMAIN_MODELS:
                        rows = db.query(model).order_by(model.id.asc()).all()
                        if not rows:
                            continue
                        col_names = [c.name for c in model.__table__.columns]
                        payload = [{c: getattr(r, c) for c in col_names} for r in rows]
                        dst_conn.execute(model.__table__.insert(), payload)
            finally:
                tmp_engine.dispose()

        with open(tmp_path, "rb") as f:
            raw_bytes = f.read()

        # Verify integrity before saving
        v_path, _ = _validate_sqlite_bytes(raw_bytes)
        if os.path.exists(v_path):
            os.remove(v_path)
        return raw_bytes
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


def _save_snapshot(db: Session, filename: str, raw_bytes: bytes, is_auto_snapshot: bool, created_by: str) -> SystemBackup:
    existing = db.query(SystemBackup).filter(SystemBackup.filename == filename).first()
    if existing:
        existing.size_bytes = len(raw_bytes)
        existing.is_auto_snapshot = is_auto_snapshot
        existing.data = raw_bytes
        existing.created_at = datetime.utcnow()
        record = existing
    else:
        record = SystemBackup(
            filename=filename,
            size_bytes=len(raw_bytes),
            is_auto_snapshot=is_auto_snapshot,
            created_by=created_by,
            data=raw_bytes,
            created_at=datetime.utcnow(),
        )
        db.add(record)
    db.commit()
    db.refresh(record)
    _try_write_local_backup(filename, raw_bytes)
    return record


def _to_backup_info(filename: str, size_bytes: int, created_at: datetime, is_auto: bool) -> BackupInfo:
    return BackupInfo(
        filename=filename,
        size_bytes=size_bytes,
        size_kb=round(size_bytes / 1024.0, 1),
        created_at=created_at.strftime("%d-%b-%Y %I:%M %p"),
        is_auto_snapshot=is_auto,
    )


@router.get("/list", response_model=List[BackupInfo])
def list_backups(admin: User = Depends(get_current_admin), db: Session = Depends(get_db)):
    """Master Admin: List available database snapshots (DB-backed for serverless + local files)."""
    _ensure_backup_table()
    rows = (
        db.query(
            SystemBackup.filename,
            SystemBackup.size_bytes,
            SystemBackup.created_at,
            SystemBackup.is_auto_snapshot,
        )
        .order_by(SystemBackup.created_at.desc(), SystemBackup.id.desc())
        .all()
    )
    seen = set()
    backups: List[BackupInfo] = []
    for fname, size_b, created_at, is_auto in rows:
        seen.add(fname)
        backups.append(_to_backup_info(fname, size_b, created_at, bool(is_auto)))

    # Include any pre-existing local backups in SQLite dev mode
    if _is_sqlite() and os.path.isdir(BACKUP_DIR):
        for f in sorted(os.listdir(BACKUP_DIR), reverse=True):
            if f.endswith(".db") and f not in seen:
                fp = os.path.join(BACKUP_DIR, f)
                stat = os.stat(fp)
                backups.append(
                    _to_backup_info(
                        f,
                        stat.st_size,
                        datetime.fromtimestamp(stat.st_mtime),
                        f.startswith("pre-restore-safety-"),
                    )
                )
    return backups


@router.post("/create", response_model=BackupInfo)
def create_backup(admin: User = Depends(get_current_admin), db: Session = Depends(get_db)):
    """Master Admin: Generate a complete, verified SQLite snapshot of the active database."""
    _ensure_backup_table()
    timestamp_str = datetime.utcnow().strftime("%Y%m%d-%H%M%S")
    backup_filename = f"mybilling-backup-{timestamp_str}.db"
    try:
        raw_bytes = _export_db_to_sqlite_bytes(db)
        record = _save_snapshot(db, backup_filename, raw_bytes, is_auto_snapshot=False, created_by=admin.email)
        return _to_backup_info(record.filename, record.size_bytes, record.created_at, record.is_auto_snapshot)
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Backup process failed: {str(e)}")


def _restore_postgresql_from_sqlite(db: Session, src_sqlite_path: str, current_admin_id: int) -> int:
    """Transactionally restore domain tables from a validated SQLite snapshot into PostgreSQL."""
    src_conn = sqlite3.connect(src_sqlite_path)
    src_conn.row_factory = sqlite3.Row
    try:
        src_cur = src_conn.cursor()
        src_cur.execute("SELECT name FROM sqlite_master WHERE type='table';")
        available_tables = {r[0] for r in src_cur.fetchall()}

        # 1. Delete child-to-parent business records (keep user_sessions & system_backups intact)
        for model in reversed(DOMAIN_MODELS):
            if model is User:
                continue
            db.execute(model.__table__.delete())

        # 2. Upsert users without cascade-deleting active admin session
        restored_tables = 0
        if "users" in available_tables:
            user_cols = [c.name for c in User.__table__.columns]
            src_cur.execute("SELECT * FROM users")
            src_users = [dict(r) for r in src_cur.fetchall()]
            src_user_ids = {u["id"] for u in src_users}

            for u_row in src_users:
                clean_u = {k: u_row.get(k) for k in user_cols if k in u_row}
                for bool_col in ("is_active",):
                    if bool_col in clean_u and clean_u[bool_col] is not None:
                        clean_u[bool_col] = bool(clean_u[bool_col])
                for dt_col in ("created_at", "updated_at"):
                    if isinstance(clean_u.get(dt_col), str):
                        clean_u[dt_col] = datetime.fromisoformat(clean_u[dt_col])

                existing_u = db.query(User).filter(User.id == clean_u["id"]).first()
                if existing_u:
                    for k, v in clean_u.items():
                        if k != "id":
                            setattr(existing_u, k, v)
                else:
                    db.execute(User.__table__.insert(), [clean_u])

            if src_user_ids:
                db.query(User).filter(~User.id.in_(src_user_ids), User.id != current_admin_id).delete(
                    synchronize_session=False
                )
            restored_tables += 1

        # 3. Insert domain tables in parent-to-child FK order
        for model in DOMAIN_MODELS:
            if model is User:
                continue
            table_name = model.__tablename__
            if table_name not in available_tables:
                continue

            src_cur.execute(f"SELECT * FROM {table_name}")
            rows = [dict(r) for r in src_cur.fetchall()]
            col_objs = {c.name: c for c in model.__table__.columns}
            col_names = list(col_objs.keys())

            if rows:
                cleaned_rows = []
                for row in rows:
                    item = {}
                    for col_name in col_names:
                        if col_name not in row:
                            continue
                        val = row[col_name]
                        col_type = str(col_objs[col_name].type).upper()
                        if val is not None and "BOOL" in col_type:
                            val = bool(val)
                        elif isinstance(val, str) and "DATETIME" in col_type:
                            val = datetime.fromisoformat(val)
                        item[col_name] = val
                    cleaned_rows.append(item)
                db.execute(model.__table__.insert(), cleaned_rows)
            restored_tables += 1

        # 4. Resync PostgreSQL serial sequences so future inserts never hit PK collisions
        for model in DOMAIN_MODELS:
            tbl = model.__tablename__
            db.execute(
                text(
                    f"SELECT setval(pg_get_serial_sequence('{tbl}', 'id'), "
                    f"COALESCE((SELECT MAX(id) FROM {tbl}), 1), true)"
                )
            )

        db.commit()
        return restored_tables
    except Exception:
        db.rollback()
        raise
    finally:
        src_conn.close()


@router.post("/restore")
async def restore_backup(
    filename: Optional[str] = Query(None),
    file: Optional[UploadFile] = File(None),
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    """Master Admin: Validate backup file, create pre-restore safety snapshot, and restore atomically."""
    _ensure_backup_table()
    if not file and not filename:
        raise HTTPException(status_code=400, detail="Provide either a backup filename or upload a .db file.")

    if file is not None:
        raw_bytes = await file.read()
        source_label = file.filename or "uploaded-backup.db"
    else:
        clean_name = _validate_filename(filename or "")
        source_label = clean_name
        record = db.query(SystemBackup).filter(SystemBackup.filename == clean_name).first()
        if record:
            raw_bytes = record.data
        elif _is_sqlite() and os.path.exists(os.path.join(BACKUP_DIR, clean_name)):
            with open(os.path.join(BACKUP_DIR, clean_name), "rb") as f:
                raw_bytes = f.read()
        else:
            raise HTTPException(status_code=404, detail=f"Backup snapshot '{clean_name}' not found.")

    tmp_src_path, tables = _validate_sqlite_bytes(raw_bytes)
    try:
        # 1. Mandatory pre-restore safety backup before touching live DB
        pre_restore_ts = datetime.utcnow().strftime("%Y%m%d-%H%M%S")
        safety_filename = f"pre-restore-safety-{pre_restore_ts}.db"
        safety_bytes = _export_db_to_sqlite_bytes(db)
        _save_snapshot(db, safety_filename, safety_bytes, is_auto_snapshot=True, created_by=admin.email)

        # 2. Perform atomic restore
        if _is_sqlite():
            saved_backups = [
                {
                    "filename": b.filename,
                    "size_bytes": b.size_bytes,
                    "is_auto_snapshot": b.is_auto_snapshot,
                    "created_by": b.created_by,
                    "data": b.data,
                    "created_at": b.created_at,
                }
                for b in db.query(SystemBackup).all()
            ]
            db.close()
            engine.dispose()

            src_conn = sqlite3.connect(tmp_src_path)
            dst_conn = sqlite3.connect(DB_PATH)
            try:
                with dst_conn:
                    src_conn.backup(dst_conn)
            finally:
                dst_conn.close()
                src_conn.close()

            # Ensure system_backups table + safety snapshot remain intact after SQLite overwrite
            Base.metadata.create_all(bind=engine, tables=[SystemBackup.__table__])
            with engine.begin() as conn:
                for sb in saved_backups:
                    exists = conn.execute(
                        text("SELECT 1 FROM system_backups WHERE filename = :f"),
                        {"f": sb["filename"]},
                    ).fetchone()
                    if not exists:
                        conn.execute(SystemBackup.__table__.insert(), [sb])

            tables_restored = len([t for t in tables if not t.startswith("sqlite_")])
        else:
            tables_restored = _restore_postgresql_from_sqlite(db, tmp_src_path, admin.id)

        return {
            "success": True,
            "message": f"Successfully restored system from '{source_label}'. Pre-restore safety snapshot saved.",
            "safety_snapshot": safety_filename,
            "tables_restored": tables_restored,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Restore operation failed: {str(e)}")
    finally:
        if os.path.exists(tmp_src_path):
            os.remove(tmp_src_path)


@router.get("/download/{filename}")
def download_backup(
    filename: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    """Master Admin: Download a snapshot .db file."""
    clean_name = _validate_filename(filename)
    record = db.query(SystemBackup).filter(SystemBackup.filename == clean_name).first()
    if record:
        raw_bytes = record.data
    elif _is_sqlite() and os.path.exists(os.path.join(BACKUP_DIR, clean_name)):
        with open(os.path.join(BACKUP_DIR, clean_name), "rb") as f:
            raw_bytes = f.read()
    else:
        raise HTTPException(status_code=404, detail=f"Backup file '{clean_name}' not found.")

    return Response(
        content=raw_bytes,
        media_type="application/x-sqlite3",
        headers={"Content-Disposition": f'attachment; filename="{clean_name}"'},
    )


@router.delete("/{filename}")
def delete_backup(
    filename: str,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    """Master Admin: Remove a backup snapshot."""
    clean_name = _validate_filename(filename)
    record = db.query(SystemBackup).filter(SystemBackup.filename == clean_name).first()
    deleted_any = False
    if record:
        db.delete(record)
        db.commit()
        deleted_any = True

    local_fp = os.path.join(BACKUP_DIR, clean_name)
    if _is_sqlite() and os.path.exists(local_fp):
        try:
            os.remove(local_fp)
            deleted_any = True
        except OSError:
            pass

    if not deleted_any:
        raise HTTPException(status_code=404, detail="Backup file not found.")
    return {"success": True, "message": f"Snapshot '{clean_name}' deleted."}
