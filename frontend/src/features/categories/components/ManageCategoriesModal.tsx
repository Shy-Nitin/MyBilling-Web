import React, { useState, useEffect } from "react";
import { Plus, Edit2, Trash2, Tag, Loader2, Check } from "lucide-react";
import { Modal } from "../../../components/common/Modal";
import { ConfirmDialog } from "../../../components/common/ConfirmDialog";
import { Category } from "../../../types";
import { categoryService } from "../services/categoryService";

interface ManageCategoriesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCategoriesChanged?: () => void;
}

export const ManageCategoriesModal: React.FC<ManageCategoriesModalProps> = ({
  isOpen,
  onClose,
  onCategoriesChanged,
}) => {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  // Form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      loadCategories();
    }
  }, [isOpen]);

  const loadCategories = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await categoryService.getCategories();
      setCategories(data);
    } catch (err: any) {
      setError(err?.message || "Failed to load categories.");
    } finally {
      setLoading(false);
    }
  };

  const handleEditClick = (cat: Category) => {
    setEditingId(cat.id);
    setName(cat.name);
    setDescription(cat.description || "");
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setName("");
    setDescription("");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    try {
      setIsSaving(true);
      setError(null);
      if (editingId) {
        await categoryService.updateCategory(editingId, { name: name.trim(), description: description.trim() });
      } else {
        await categoryService.createCategory({ name: name.trim(), description: description.trim() });
      }
      handleCancelEdit();
      await loadCategories();
      if (onCategoriesChanged) onCategoriesChanged();
    } catch (err: any) {
      setError(err?.message || "Failed to save category.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!categoryToDelete) return;
    try {
      setIsDeleting(true);
      await categoryService.deleteCategory(categoryToDelete.id, "General");
      setCategoryToDelete(null);
      await loadCategories();
      if (onCategoriesChanged) onCategoriesChanged();
    } catch (err: any) {
      setCategoryToDelete(null);
      setError(err?.message || "Failed to delete category.");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Manage Product Categories"
      subtitle="Organize inventory by departments & product types."
      maxWidth="max-w-xl"
    >
      <div className="flex flex-col gap-4 py-2">
        {/* Category Add/Edit Form */}
        <form onSubmit={handleSave} className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-primary" />
              <span>{editingId ? "Edit Category" : "Add New Category"}</span>
            </span>
            {editingId && (
              <button
                type="button"
                onClick={handleCancelEdit}
                className="text-[11px] text-slate-500 hover:text-slate-800 underline"
              >
                Cancel
              </button>
            )}
          </div>

          {error && <p className="text-xs text-rose-600 bg-rose-50 p-2 rounded border border-rose-200">{error}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-mono text-slate-500 uppercase block mb-1">
                Category Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Spices & Masalas"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs text-slate-800 font-medium focus:ring-1 focus:ring-primary outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-mono text-slate-500 uppercase block mb-1">
                Description
              </label>
              <input
                type="text"
                placeholder="Short description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs text-slate-800 font-medium focus:ring-1 focus:ring-primary outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSaving || !name.trim()}
              className="px-4 py-1.5 bg-primary text-white text-xs font-semibold rounded-lg hover:bg-primary/90 transition-colors flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : editingId ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Update Category</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Category</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Existing Categories List */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="bg-slate-100/80 px-3 py-2 border-b border-slate-200 text-[11px] font-mono text-slate-600 font-semibold uppercase flex justify-between">
            <span>Existing Categories ({categories.length})</span>
            <span>Actions</span>
          </div>

          <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
            {loading ? (
              <div className="p-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                <span>Loading categories...</span>
              </div>
            ) : categories.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No categories found. Add your first category above.
              </div>
            ) : (
              categories.map((c) => (
                <div key={c.id} className="p-2.5 flex items-center justify-between hover:bg-slate-50/80 transition-colors">
                  <div className="flex flex-col">
                    <span className="text-xs font-semibold text-slate-800">{c.name}</span>
                    {c.description && <span className="text-[11px] text-slate-500">{c.description}</span>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleEditClick(c)}
                      className="p-1 rounded hover:bg-amber-50 text-slate-600 hover:text-amber-700 transition-colors"
                      title="Edit Category"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    {c.name.toLowerCase() !== "general" && (
                      <button
                        type="button"
                        onClick={() => setCategoryToDelete(c)}
                        className="p-1 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors"
                        title="Delete Category (Reassigns products to General)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-200 transition-colors"
          >
            Done
          </button>
        </div>
      </div>

      <ConfirmDialog
        isOpen={!!categoryToDelete}
        onClose={() => setCategoryToDelete(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Category?"
        subtitle="Products remain safe and active."
        message={`Are you sure you want to delete category '${categoryToDelete?.name}'? Existing products in this category will be safely reassigned to 'General'.`}
        confirmText="Delete Category"
        variant="danger"
        isLoading={isDeleting}
      />
    </Modal>
  );
};
