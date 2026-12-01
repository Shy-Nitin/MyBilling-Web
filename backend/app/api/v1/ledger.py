from fastapi import APIRouter, Depends, Query
from sqlalchemy import func
from sqlalchemy.orm import Session
from typing import List, Optional
from datetime import datetime
from backend.app.core.database import get_db
from backend.app.models.ledger import LedgerEntry
from backend.app.models.shop import Shop
from backend.app.models.supplier import Supplier
from backend.app.models.user import User
from backend.app.schemas.ledger import LedgerEntryCreate, LedgerEntryResponse
from backend.app.api.deps import get_current_user

router = APIRouter()

@router.get("", response_model=List[LedgerEntryResponse])
def list_ledger_entries(
    account_type: Optional[str] = None,
    reference_type: Optional[str] = None,
    limit: int = 100,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = db.query(LedgerEntry).filter(LedgerEntry.user_id == current_user.id)
    if account_type and account_type != "All":
        query = query.filter(LedgerEntry.account_type == account_type)
    if reference_type and reference_type != "All":
        query = query.filter(LedgerEntry.reference_type == reference_type)
    return query.order_by(LedgerEntry.transaction_date.desc(), LedgerEntry.id.desc()).limit(limit).all()

@router.get("/summary")
def get_ledger_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    ledger_rows = (
        db.query(
            LedgerEntry.account_type,
            func.coalesce(func.sum(LedgerEntry.debit_amount), 0.0).label("debits"),
            func.coalesce(func.sum(LedgerEntry.credit_amount), 0.0).label("credits"),
        )
        .filter(LedgerEntry.user_id == current_user.id, LedgerEntry.account_type.in_(["CASH", "BANK"]))
        .group_by(LedgerEntry.account_type)
        .all()
    )
    balances = {row.account_type: float(row.debits or 0.0) - float(row.credits or 0.0) for row in ledger_rows}
    cash_in_drawer = balances.get("CASH", 0.0)
    bank_balance = balances.get("BANK", 0.0)

    total_receivable = db.query(func.coalesce(func.sum(Shop.current_balance), 0.0)).filter(Shop.user_id == current_user.id).scalar() or 0.0
    total_payable = db.query(func.coalesce(func.sum(Supplier.outstanding_balance), 0.0)).filter(Supplier.user_id == current_user.id).scalar() or 0.0

    return {
        "cash_in_drawer": round(max(0.0, cash_in_drawer), 2),
        "bank_balance": round(max(0.0, bank_balance), 2),
        "total_receivables": round(float(total_receivable), 2),
        "total_payables": round(float(total_payable), 2),
    }

@router.post("", response_model=LedgerEntryResponse)
def create_manual_voucher(
    entry_in: LedgerEntryCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    entry_count = db.query(LedgerEntry).filter(LedgerEntry.user_id == current_user.id).count() + 1
    entry_number = f"MAN-{datetime.utcnow().strftime('%Y%m')}-{entry_count:05d}"
    
    entry = LedgerEntry(
        user_id=current_user.id,
        entry_number=entry_number,
        transaction_date=entry_in.transaction_date or datetime.utcnow(),
        reference_type=entry_in.reference_type,
        reference_id=entry_in.reference_id,
        shop_id=entry_in.shop_id,
        supplier_id=entry_in.supplier_id,
        account_type=entry_in.account_type,
        description=entry_in.description,
        debit_amount=entry_in.debit_amount,
        credit_amount=entry_in.credit_amount,
        running_balance=0.0,
        payment_mode=entry_in.payment_mode
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry
