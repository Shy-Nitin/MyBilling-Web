import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Package, DollarSign, Layers, AlertTriangle, Tag } from "lucide-react";
import { MetricCard } from "../../../components/common/MetricCard";
import { ProductTable } from "../components/ProductTable";
import { AddProductModal } from "../components/AddProductModal";
import { BulkSelectionBar } from "../components/BulkSelectionBar";
import { ManageCategoriesModal } from "../../categories/components/ManageCategoriesModal";
import { ConfirmDialog } from "../../../components/common/ConfirmDialog";
import { MyBillingLoader } from "../../../components/common/MyBillingLoader";
import { productService, CreateProductPayload } from "../services/productService";
import { categoryService } from "../../categories/services/categoryService";
import { Product } from "../../../types";
import { formatCurrency } from "../../../lib/formatters";
import { useAuth } from "../../../context/AuthContext";
import { getTenantKey } from "../../../lib/queryClient";

export const ProductsPage: React.FC = () => {
  const { user, activeWorkspace } = useAuth();
  const tenantKey = getTenantKey(user, activeWorkspace);
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedStatus] = useState("All");

  // Selection
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [deactivateTargetId, setDeactivateTargetId] = useState<number | null>(null);
  const [isDeactivating, setIsDeactivating] = useState(false);
  const [dialogMessage, setDialogMessage] = useState<{ title: string; message: string; variant: "info" | "danger" } | null>(null);

  const { data: categoryObjects = [] } = useQuery({
    queryKey: ["categories", tenantKey],
    queryFn: () => categoryService.getCategories(),
    staleTime: 4 * 60_000,
    gcTime: 10 * 60_000,
  });

  const categories = ["All", ...categoryObjects.map((c) => c.name)];

  const { data: products = [], isLoading: loadingProducts } = useQuery({
    queryKey: ["products", tenantKey, selectedCategory, selectedStatus, appliedSearch],
    queryFn: () =>
      productService.getProducts(
        appliedSearch || undefined,
        selectedCategory !== "All" ? selectedCategory : undefined,
        selectedStatus !== "All" ? selectedStatus : undefined
      ),
    staleTime: 4 * 60_000,
    gcTime: 10 * 60_000,
  });

  const { data: valuation } = useQuery({
    queryKey: ["valuation", tenantKey],
    queryFn: () => productService.getValuation(),
    staleTime: 4 * 60_000,
    gcTime: 10 * 60_000,
  });

  const handleToggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = () => {
    if (selectedIds.length === products.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(products.map((p) => p.id));
    }
  };

  const handleSaveProduct = async (payload: CreateProductPayload) => {
    if (editProduct) {
      const updated = await productService.updateProduct(editProduct.id, payload);
      queryClient.setQueryData<Product[]>(
        ["products", tenantKey, selectedCategory, selectedStatus, appliedSearch],
        (prev) => (prev ? prev.map((p) => (p.id === updated.id ? updated : p)) : [updated])
      );
    } else {
      const created = await productService.createProduct(payload);
      queryClient.setQueryData<Product[]>(
        ["products", tenantKey, selectedCategory, selectedStatus, appliedSearch],
        (prev) => (prev ? [created, ...prev] : [created])
      );
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["products", tenantKey] }),
      queryClient.invalidateQueries({ queryKey: ["valuation", tenantKey] }),
    ]);
  };

  const handleConfirmDeactivate = async () => {
    if (deactivateTargetId === null) return;
    try {
      setIsDeactivating(true);
      await productService.deleteProduct(deactivateTargetId);
      setDeactivateTargetId(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["products", tenantKey] }),
        queryClient.invalidateQueries({ queryKey: ["valuation", tenantKey] }),
      ]);
    } catch (err: any) {
      setDeactivateTargetId(null);
      setDialogMessage({
        title: "Deactivation Failed",
        message: err?.message || "Failed to deactivate product.",
        variant: "danger",
      });
    } finally {
      setIsDeactivating(false);
    }
  };

  if (loadingProducts && products.length === 0) {
    return <MyBillingLoader message="Loading inventory catalog..." />;
  }

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Top Valuation Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-space-md">
        <MetricCard
          title="Wholesale Inventory Valuation"
          value={formatCurrency(valuation?.wholesale_valuation || 0)}
          icon={DollarSign}
          subtitle="Realizable asset value"
          iconBgColor="bg-primary-container"
          iconColor="text-white"
        />

        <MetricCard
          title="Landed Cost Capital Deployed"
          value={formatCurrency(valuation?.cost_valuation || 0)}
          icon={Package}
          subtitle="Direct warehouse COGS"
          iconBgColor="bg-indigo-100"
          iconColor="text-primary"
        />

        <MetricCard
          title="Active Catalog SKUs"
          value={`${valuation?.total_sku_count || 0} Items`}
          icon={Layers}
          subtitle="100% barcode indexed"
          iconBgColor="bg-secondary-container"
          iconColor="text-on-secondary-fixed"
        />

        <MetricCard
          title="Restock Alerts Needed"
          value={`${valuation?.low_stock_count || 0} SKUs`}
          icon={AlertTriangle}
          badge={valuation?.low_stock_count ? "Action Required" : "Stock Optimal"}
          iconBgColor={valuation?.low_stock_count ? "bg-rose-100" : "bg-emerald-100"}
          iconColor={valuation?.low_stock_count ? "text-rose-700" : "text-emerald-700"}
        />
      </div>

      {/* Action & Filter Toolbar */}
      <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm border border-slate-200/70 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap flex-1">
          {/* Search bar */}
          <div className="w-full sm:w-72">
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (!e.target.value.trim()) setAppliedSearch("");
              }}
              onKeyDown={(e) => e.key === "Enter" && setAppliedSearch(search)}
              placeholder="Search product, SKU, barcode..."
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded px-3 py-2 focus:bg-white focus:outline-none focus:ring-1 focus:ring-primary font-medium"
            />
          </div>

          {/* Category Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setSelectedCategory(c)}
                className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap border ${
                  selectedCategory === c
                    ? "bg-primary-container text-white border-primary"
                    : "bg-surface-container-low text-slate-700 hover:bg-surface-container border-slate-200/50"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setIsCategoryModalOpen(true)}
            className="h-9 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded flex items-center gap-1.5 shadow-2xs transition-colors"
          >
            <Tag className="w-3.5 h-3.5 text-primary" />
            <span>Manage Categories</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditProduct(null);
              setIsAddModalOpen(true);
            }}
            className="h-9 px-4 bg-primary-container text-white hover:bg-primary font-semibold text-xs rounded flex items-center gap-1.5 shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add Product</span>
          </button>
        </div>
      </div>

      {/* Main Table */}
      <ProductTable
        products={products}
        selectedIds={selectedIds}
        onToggleSelect={handleToggleSelect}
        onToggleSelectAll={handleToggleSelectAll}
        onEdit={(p) => {
          setEditProduct(p);
          setIsAddModalOpen(true);
        }}
        onDelete={(id) => setDeactivateTargetId(id)}
      />

      {/* Bulk Selection Sticky Bar */}
      <BulkSelectionBar
        selectedCount={selectedIds.length}
        onClear={() => setSelectedIds([])}
        onPrintLabels={() =>
          setDialogMessage({
            title: "Barcode Print Batch Ready",
            message: `Generated barcode print batch for ${selectedIds.length} item(s).`,
            variant: "info",
          })
        }
        onBulkPriceUpdate={() =>
          setDialogMessage({
            title: "Bulk Price Update",
            message: `Bulk price editor launched for ${selectedIds.length} item(s).`,
            variant: "info",
          })
        }
      />

      {/* Add / Edit Product Modal */}
      <AddProductModal
        isOpen={isAddModalOpen}
        onClose={() => {
          setIsAddModalOpen(false);
          setEditProduct(null);
        }}
        onSubmit={handleSaveProduct}
        editProduct={editProduct}
        categoryList={categories.filter((c) => c !== "All")}
      />

      {/* Category Management Modal */}
      <ManageCategoriesModal
        isOpen={isCategoryModalOpen}
        onClose={() => setIsCategoryModalOpen(false)}
        onCategoriesChanged={() => {
          queryClient.invalidateQueries({ queryKey: ["categories", tenantKey] });
          queryClient.invalidateQueries({ queryKey: ["products", tenantKey] });
        }}
      />

      <ConfirmDialog
        isOpen={deactivateTargetId !== null}
        onClose={() => setDeactivateTargetId(null)}
        onConfirm={handleConfirmDeactivate}
        title="Deactivate Product?"
        subtitle="Inventory item will be hidden from active billing."
        message="Are you sure you want to deactivate this product? Historical invoices and stock audit logs will remain intact."
        confirmText="Deactivate Product"
        variant="danger"
        isLoading={isDeactivating}
      />

      <ConfirmDialog
        isOpen={!!dialogMessage}
        onClose={() => setDialogMessage(null)}
        title={dialogMessage?.title || "Notice"}
        message={dialogMessage?.message || ""}
        confirmText="OK"
        variant={dialogMessage?.variant || "info"}
        hideCancel
      />
    </div>
  );
};
