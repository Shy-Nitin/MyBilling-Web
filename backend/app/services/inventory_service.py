from sqlalchemy.orm import Session
from sqlalchemy import func, case
from typing import List, Optional
from backend.app.models.product import Product
from backend.app.schemas.product import ProductCreate, ProductUpdate, ProductResponse

def get_stock_status(stock_qty: float, min_threshold: float) -> str:
    if stock_qty <= 0:
        return "DEPLETED"
    elif stock_qty < min_threshold * 0.5:
        return "LOW"
    elif stock_qty <= min_threshold:
        return "MODERATE"
    else:
        return "SAFE"

def get_products(db: Session, search: Optional[str] = None, category: Optional[str] = None, status: Optional[str] = None, user_id: int = 1) -> List[ProductResponse]:
    query = db.query(Product).filter(Product.is_active == True, Product.user_id == user_id)
    
    if search:
        search_pattern = f"%{search}%"
        query = query.filter(
            (Product.name.ilike(search_pattern)) | 
            (Product.sku.ilike(search_pattern)) |
            (Product.barcode.ilike(search_pattern)) |
            (Product.brand.ilike(search_pattern))
        )
    
    if category and category != "All":
        query = query.filter(Product.category == category)

    products = query.order_by(Product.id.desc()).all()
    results = []
    
    for p in products:
        st = get_stock_status(p.stock_qty, p.min_stock_threshold)
        if status and status != "All" and st != status.upper():
            continue
        
        resp = ProductResponse.model_validate(p)
        resp.stock_status = st
        results.append(resp)
        
    return results

def get_inventory_valuation(db: Session, user_id: int = 1) -> dict:
    row = db.query(
        func.coalesce(func.sum(Product.landed_cost * case((Product.stock_qty > 0, Product.stock_qty), else_=0.0)), 0.0).label("cost_val"),
        func.coalesce(func.sum(Product.wholesale_rate * case((Product.stock_qty > 0, Product.stock_qty), else_=0.0)), 0.0).label("wholesale_val"),
        func.count(Product.id).label("total_count"),
        func.coalesce(func.sum(case((Product.stock_qty <= Product.min_stock_threshold, 1), else_=0)), 0).label("low_count"),
    ).filter(Product.is_active == True, Product.user_id == user_id).first()

    return {
        "cost_valuation": round(float(row.cost_val or 0.0), 2),
        "wholesale_valuation": round(float(row.wholesale_val or 0.0), 2),
        "total_sku_count": int(row.total_count or 0),
        "low_stock_count": int(row.low_count or 0),
    }
