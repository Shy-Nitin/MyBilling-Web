import React, { useState, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Store, Edit3, XCircle } from "lucide-react";
import { ProductSearch } from "../components/ProductSearch";
import { ProductGrid } from "../components/ProductGrid";
import { BillItemsTable, CartItem } from "../components/BillItemsTable";
import { PaymentMethodSelector } from "../components/PaymentMethodSelector";
import { BillSummary } from "../components/BillSummary";
import { InvoiceSuccessModal } from "../components/InvoiceSuccessModal";
import { ConfirmDialog } from "../../../components/common/ConfirmDialog";
import { MyBillingLoader } from "../../../components/common/MyBillingLoader";
import { AddProductModal } from "../../products/components/AddProductModal";
import { productService, CreateProductPayload } from "../../products/services/productService";
import { billingService } from "../services/billingService";
import { categoryService } from "../../categories/services/categoryService";
import { settingsService } from "../../settings/services/settingsService";
import { Product, Invoice } from "../../../types";
import { useAuth } from "../../../context/AuthContext";
import { getTenantKey } from "../../../lib/queryClient";

interface BillingDraft {
  cart: CartItem[];
  extraDiscount: number;
  selectedShopId: number | null;
  customerName: string;
  customerPhone: string;
  paymentMode: "CASH" | "UPI" | "UDHAR_CREDIT" | "SPLIT";
  paidAmount: number;
}

const getDraftStorageKey = (tenantKey: string) => `mybilling_billing_draft_${tenantKey}`;

const readDraft = (tenantKey: string): Partial<BillingDraft> => {
  if (typeof window === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(getDraftStorageKey(tenantKey));
    return raw ? (JSON.parse(raw) as Partial<BillingDraft>) : {};
  } catch {
    return {};
  }
};

const clearDraft = (tenantKey: string) => {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(getDraftStorageKey(tenantKey));
  } catch {
    // ignore storage errors
  }
};

interface BillingPageProps {
  onNavigate?: (path: string) => void;
}

export const BillingPage: React.FC<BillingPageProps> = () => {
  const { user, activeWorkspace } = useAuth();
  const tenantKey = getTenantKey(user, activeWorkspace);
  const queryClient = useQueryClient();

  const isEditUrlRef = useRef(
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("edit")
  );
  const initialDraft = isEditUrlRef.current ? {} : readDraft(tenantKey);

  // Edit mode state
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);

  // Filters & selection
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedShopId, setSelectedShopId] = useState<number | null>(
    initialDraft.selectedShopId ?? null
  );
  const [customerName, setCustomerName] = useState(
    initialDraft.customerName ?? "Counter Walk-in Retail"
  );
  const [customerPhone, setCustomerPhone] = useState(initialDraft.customerPhone ?? "");

  // Cart state
  const [cart, setCart] = useState<CartItem[]>(
    Array.isArray(initialDraft.cart) ? initialDraft.cart : []
  );
  const [extraDiscount, setExtraDiscount] = useState<number>(initialDraft.extraDiscount ?? 0);
  const [paymentMode, setPaymentMode] = useState<"CASH" | "UPI" | "UDHAR_CREDIT" | "SPLIT">(
    initialDraft.paymentMode ?? "CASH"
  );
  const [paidAmount, setPaidAmount] = useState<number>(initialDraft.paidAmount ?? 0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Quick-add product modal
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);

  // Success modal & errors
  const [lastInvoice, setLastInvoice] = useState<Invoice | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Submission lock ref to block fast double-clicks
  const isLockedRef = useRef(false);

  // Persist draft bill in sessionStorage so switching tabs never clears the cart
  useEffect(() => {
    if (isEditUrlRef.current || editingInvoice) return;
    try {
      const draft: BillingDraft = {
        cart,
        extraDiscount,
        selectedShopId,
        customerName,
        customerPhone,
        paymentMode,
        paidAmount,
      };
      if (
        cart.length === 0 &&
        extraDiscount === 0 &&
        selectedShopId === null &&
        customerName === "Counter Walk-in Retail" &&
        !customerPhone &&
        paymentMode === "CASH" &&
        paidAmount === 0
      ) {
        clearDraft(tenantKey);
      } else {
        sessionStorage.setItem(getDraftStorageKey(tenantKey), JSON.stringify(draft));
      }
    } catch {
      // ignore storage quota errors
    }
  }, [tenantKey, editingInvoice, cart, extraDiscount, selectedShopId, customerName, customerPhone, paymentMode, paidAmount]);

  const { data: products = [], isLoading: loadingProducts } = useQuery({
    queryKey: ["products", tenantKey, "billing"],
    queryFn: () => billingService.getProducts(),
    staleTime: 4 * 60_000,
    gcTime: 10 * 60_000,
  });

  const { data: categoryObjects = [] } = useQuery({
    queryKey: ["categories", tenantKey],
    queryFn: () => categoryService.getCategories(true),
    staleTime: 4 * 60_000,
    gcTime: 10 * 60_000,
  });

  const { data: shops = [] } = useQuery({
    queryKey: ["shops", tenantKey, "billing"],
    queryFn: () => billingService.getShops(),
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
  });

  const { data: settings = null } = useQuery({
    queryKey: ["settings", tenantKey],
    queryFn: () => settingsService.getSettings().catch(() => null),
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
  });

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const editId = urlParams.get("edit");
    if (editId) {
      loadInvoiceForEdit(parseInt(editId, 10));
    }
  }, []);

  const loadInvoiceForEdit = async (invoiceId: number) => {
    try {
      const inv = await billingService.getInvoiceById(invoiceId);
      if (inv) {
        setEditingInvoice(inv);
        setSelectedShopId(inv.shop_id || null);
        setCustomerName(inv.customer_name);
        setCustomerPhone(inv.customer_phone || "");
        setPaymentMode(inv.payment_mode as any);
        setPaidAmount(inv.paid_amount || 0);
        setExtraDiscount(inv.discount_amount || 0);

        // Map items to cart
        const cartItems: CartItem[] = (inv.items || []).map((it) => ({
          product_id: it.product_id,
          sku: it.sku,
          name: it.product_name,
          pack_size: it.pack_size || "1 unit",
          unit: it.unit || "PCS",
          quantity: it.quantity,
          unit_rate: it.unit_rate,
          discount_percent: it.discount_percent,
          tax_rate: 0.0,
          mrp: it.mrp || 0.0,
        }));
        setCart(cartItems);
      }
    } catch (err) {
      console.error("Failed to load invoice for editing", err);
      setErrorMessage("Failed to load existing invoice for editing.");
    }
  };

  const handleSelectShop = (shopIdStr: string) => {
    if (!shopIdStr) {
      setSelectedShopId(null);
      setCustomerName("Counter Walk-in Retail");
      setCustomerPhone("");
      if (paymentMode === "UDHAR_CREDIT") setPaymentMode("CASH");
      return;
    }
    const id = parseInt(shopIdStr, 10);
    const shop = shops.find((s) => s.id === id);
    if (shop) {
      setSelectedShopId(id);
      setCustomerName(shop.name);
      setCustomerPhone(shop.phone || "");
    }
  };

  const handleAddToCart = (product: Product) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.product_id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product_id === product.id ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      const baseMrp = product.mrp > 0 ? product.mrp : product.wholesale_rate;
      const initialDisc =
        baseMrp > 0 && product.wholesale_rate < baseMrp
          ? Math.round(((baseMrp - product.wholesale_rate) / baseMrp) * 100 * 100) / 100
          : 0;

      return [
        ...prev,
        {
          product_id: product.id,
          sku: product.sku,
          name: product.name,
          pack_size: product.pack_size,
          unit: product.unit || "PCS",
          quantity: 1,
          unit_rate: product.wholesale_rate,
          discount_percent: initialDisc,
          tax_rate: 0.0,
          mrp: baseMrp,
        },
      ];
    });
  };

  const handleUpdateQty = (productId: number, qty: number) => {
    setCart((prev) =>
      prev.map((i) => (i.product_id === productId ? { ...i, quantity: qty } : i))
    );
  };

  const handleUpdateRate = (productId: number, rate: number) => {
    setCart((prev) =>
      prev.map((i) => {
        if (i.product_id !== productId) return i;
        const disc = i.mrp > 0 ? Math.max(0, Math.round(((i.mrp - rate) / i.mrp) * 100 * 100) / 100) : i.discount_percent;
        return { ...i, unit_rate: rate, discount_percent: disc };
      })
    );
  };

  const handleUpdateDiscount = (productId: number, disc: number) => {
    setCart((prev) =>
      prev.map((i) => {
        if (i.product_id !== productId) return i;
        const baseMrp = i.mrp > 0 ? i.mrp : i.unit_rate;
        const rate = Math.round((baseMrp * (1 - disc / 100)) * 100) / 100;
        return { ...i, discount_percent: disc, unit_rate: rate };
      })
    );
  };

  const handleUpdateMrp = (productId: number, mrp: number) => {
    setCart((prev) =>
      prev.map((i) => {
        if (i.product_id !== productId) return i;
        const rate = Math.round((mrp * (1 - (i.discount_percent || 0) / 100)) * 100) / 100;
        return { ...i, mrp, unit_rate: rate };
      })
    );
  };

  const handleRemoveItem = (productId: number) => {
    setCart((prev) => prev.filter((i) => i.product_id !== productId));
  };

  // Wholesale Calculations — NO GST
  // Subtotal is the sum of discounted item rates * quantities (e.g., ₹63 * 8 = ₹504)
  const subtotal = Math.round(cart.reduce((sum, item) => sum + item.quantity * item.unit_rate, 0) * 100) / 100;
  // Grand Total is Subtotal minus manually entered Extra Discount
  const grandTotal = Math.max(0, Math.round((subtotal - extraDiscount) * 100) / 100);

  // Finalize or Update Invoice
  const handleFinalize = async () => {
    if (cart.length === 0 || isLockedRef.current || isSubmitting) return;

    try {
      isLockedRef.current = true;
      setIsSubmitting(true);

      const idempotencyKey = crypto.randomUUID();

      const payload = {
        shop_id: selectedShopId,
        customer_name: customerName,
        customer_phone: customerPhone,
        payment_mode: paymentMode,
        paid_amount:
          paymentMode === "CASH" || paymentMode === "UPI"
            ? grandTotal
            : paymentMode === "UDHAR_CREDIT"
            ? 0
            : paidAmount,
        extra_discount: extraDiscount,
        discount_amount: extraDiscount,
        idempotency_key: idempotencyKey,
        items: cart.map((i) => ({
          product_id: i.product_id,
          quantity: i.quantity,
          unit_rate: i.unit_rate,
          discount_percent: i.discount_percent,
          tax_rate: 0.0,
          mrp: i.mrp,
        })),
      };

      let result: Invoice;
      if (editingInvoice) {
        result = await billingService.updateInvoice(editingInvoice.id, payload);
      } else {
        result = await billingService.createInvoice(payload);
      }

      setLastInvoice(result);
      setShowSuccess(true);
      if (!editingInvoice) {
        clearDraft(tenantKey);
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard", tenantKey] }),
        queryClient.invalidateQueries({ queryKey: ["invoices", tenantKey] }),
        queryClient.invalidateQueries({ queryKey: ["products", tenantKey] }),
        queryClient.invalidateQueries({ queryKey: ["valuation", tenantKey] }),
        queryClient.invalidateQueries({ queryKey: ["shops", tenantKey] }),
        queryClient.invalidateQueries({ queryKey: ["ledger", tenantKey] }),
        queryClient.invalidateQueries({ queryKey: ["ledgerSummary", tenantKey] }),
        queryClient.invalidateQueries({ queryKey: ["reports", tenantKey] }),
      ]);
    } catch (err: any) {
      setErrorMessage(`Error saving invoice: ${err.message || err}`);
    } finally {
      setIsSubmitting(false);
      setTimeout(() => {
        isLockedRef.current = false;
      }, 800);
    }
  };

  const handleQuickAddProduct = async (payload: CreateProductPayload) => {
    const created = await productService.createProduct(payload);
    queryClient.setQueryData<Product[]>(["products", tenantKey, "billing"], (prev) =>
      prev ? [created, ...prev] : [created]
    );
    handleAddToCart(created);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["products", tenantKey] }),
      queryClient.invalidateQueries({ queryKey: ["valuation", tenantKey] }),
      queryClient.invalidateQueries({ queryKey: ["categories", tenantKey] }),
    ]);
  };

  const handleResetForNewBill = () => {
    isEditUrlRef.current = false;
    clearDraft(tenantKey);
    setCart([]);
    setExtraDiscount(0);
    setSelectedShopId(null);
    setCustomerName("Counter Walk-in Retail");
    setCustomerPhone("");
    setPaymentMode("CASH");
    setPaidAmount(0);
    setEditingInvoice(null);
    setShowSuccess(false);

    // Clear URL search param if present
    if (window.location.search) {
      window.history.pushState({}, "", "/billing");
    }
  };

  // Dynamic categories shared with Products section
  const categories = ["All", ...categoryObjects.map((c) => c.name)];

  const filteredProducts = products.filter((p) => {
    const matchesCat =
      selectedCategory === "All" ||
      (p.category || "").trim().toLowerCase() === selectedCategory.trim().toLowerCase();
    const matchesSearch =
      !search ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.sku.toLowerCase().includes(search.toLowerCase()) ||
      (p.barcode && p.barcode.includes(search));
    return matchesCat && matchesSearch;
  });

  if (loadingProducts && products.length === 0) {
    return <MyBillingLoader message="Loading POS register & catalog..." />;
  }

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Edit Mode Warning Banner if Editing */}
      {editingInvoice && (
        <div className="bg-amber-50 border-2 border-amber-300 p-space-md rounded-xl shadow-xs flex items-center justify-between gap-3 text-amber-900">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-200 text-amber-800 flex items-center justify-center shrink-0">
              <Edit3 className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-xs uppercase tracking-wider block font-mono">
                EDITING EXISTING INVOICE: {editingInvoice.invoice_number} (ID #{editingInvoice.id})
              </span>
              <p className="text-[11px] text-amber-800">
                Saving will update this invoice in place without creating a new invoice or changing its number.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleResetForNewBill}
            className="px-3 py-1.5 bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 font-semibold text-xs rounded-lg flex items-center gap-1.5 transition-colors shadow-2xs"
          >
            <XCircle className="w-3.5 h-3.5 text-amber-700" />
            <span>Cancel Edit</span>
          </button>
        </div>
      )}

      {/* Top Customer / Shop Context Banner */}
      <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-xs border border-slate-200/70 flex flex-col md:flex-row md:items-center justify-between gap-space-md">
        <div className="flex items-center gap-3 flex-1">
          <div className="w-10 h-10 rounded-lg bg-indigo-50 border border-indigo-200 text-primary flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1">
            {/* Shop Selector */}
            <div>
              <label className="font-mono text-[10px] text-slate-500 uppercase block font-medium">
                Select Registered Shop (Udhar Allowed)
              </label>
              <select
                value={selectedShopId || ""}
                onChange={(e) => handleSelectShop(e.target.value)}
                className="w-full font-body-sm text-xs bg-slate-50 border border-slate-200 rounded px-2 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-primary font-medium text-slate-800"
              >
                <option value="">Counter Walk-in (No Udhar)</option>
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} (Bal: ₹{s.current_balance.toLocaleString()} / Limit: ₹{s.credit_limit.toLocaleString()})
                  </option>
                ))}
              </select>
            </div>

            {/* Customer Name input */}
            <div>
              <label className="font-mono text-[10px] text-slate-500 uppercase block font-medium">
                Customer Name / Billing Identity
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Walk-in Customer"
                className="w-full font-body-sm text-xs bg-slate-50 border border-slate-200 rounded px-2 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-primary font-medium text-slate-800"
              />
            </div>
          </div>
        </div>

        {/* Counter Info Badge */}
        <div className="flex items-center gap-3 text-xs font-mono self-end md:self-auto border-t md:border-t-0 md:border-l border-slate-200 pt-2 md:pt-0 md:pl-4">
          <div>
            <span className="text-slate-400 block text-[10px]">Terminal #01</span>
            <span className="font-semibold text-slate-800">Boss Register</span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px]">Cart Items</span>
            <span className="font-bold text-primary">{cart.length} Products</span>
          </div>
        </div>
      </div>

      {/* Main Dual-Pane POS Layout: Catalog (7 Cols) & Cart (5 Cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg">
        {/* Left: Product Catalog */}
        <div className="lg:col-span-7 flex flex-col gap-space-md">
          <ProductSearch
            value={search}
            onChange={setSearch}
            categories={categories}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            onQuickAddProduct={() => setIsQuickAddOpen(true)}
          />

          <ProductGrid
            products={filteredProducts}
            onAddToCart={handleAddToCart}
          />
        </div>

        {/* Right: Live Cart & Bill Summary */}
        <div className="lg:col-span-5 flex flex-col gap-space-md bg-surface-container-lowest p-space-lg rounded-xl shadow-sm border border-slate-200/70">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div>
              <h3 className="font-headline-sm text-sm font-bold text-slate-900">
                {editingInvoice ? `Editing: ${editingInvoice.invoice_number}` : "Active Bill Ledger"}
              </h3>
              <p className="text-[11px] text-slate-500">
                {customerName} • {cart.length} item(s)
              </p>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="text-[11px] font-mono text-error hover:underline font-semibold"
              >
                Clear Cart
              </button>
            )}
          </div>

          {/* Cart Table */}
          <BillItemsTable
            items={cart}
            onUpdateQty={handleUpdateQty}
            onUpdateRate={handleUpdateRate}
            onUpdateDiscount={handleUpdateDiscount}
            onUpdateMrp={handleUpdateMrp}
            onRemoveItem={handleRemoveItem}
          />

          {/* Payment Method Selector */}
          <PaymentMethodSelector
            selectedMode={paymentMode}
            onSelectMode={setPaymentMode}
            hasShopSelected={!!selectedShopId}
          />

          {/* Bill Totals & Finalize */}
          <BillSummary
            subtotal={subtotal}
            extraDiscount={extraDiscount}
            onExtraDiscountChange={setExtraDiscount}
            total={grandTotal}
            paidAmount={paidAmount}
            onPaidAmountChange={setPaidAmount}
            paymentMode={paymentMode}
            isSubmitting={isSubmitting}
            onFinalize={handleFinalize}
            editingInvoiceNumber={editingInvoice?.invoice_number}
            upiId={settings?.upi_id}
            payeeName={settings?.upi_payee_name || settings?.store_name}
          />
        </div>
      </div>

      {/* Invoice Success Modal */}
      <InvoiceSuccessModal
        invoice={lastInvoice}
        isOpen={showSuccess}
        onClose={() => setShowSuccess(false)}
        onNewBill={handleResetForNewBill}
        isEditMode={!!editingInvoice}
        upiId={settings?.upi_id}
        payeeName={settings?.upi_payee_name || settings?.store_name}
      />

      <AddProductModal
        isOpen={isQuickAddOpen}
        onClose={() => setIsQuickAddOpen(false)}
        onSubmit={handleQuickAddProduct}
        categoryList={categories.filter((c) => c !== "All")}
      />

      <ConfirmDialog
        isOpen={!!errorMessage}
        onClose={() => setErrorMessage(null)}
        title="Billing Notice"
        message={errorMessage || ""}
        confirmText="OK"
        variant="danger"
        hideCancel
      />
    </div>
  );
};
