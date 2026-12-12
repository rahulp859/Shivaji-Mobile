import React, { useMemo, useState } from 'react';
import { Category, Product } from '../types';
import { CategoryIcon } from './CategoryIcon';
import { useAppDialog } from './AppDialogProvider';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import {
  X,
  Plus,
  Edit3,
  Trash2,
  Tag,
  AlertTriangle,
  ArrowRight,
  Layers,
  Check
} from 'lucide-react';

export const CATEGORY_ICON_CHOICES = [
  { name: 'Smartphone', label: 'Display / Phone' },
  { name: 'Shield', label: 'Tempered Glass' },
  { name: 'Battery', label: 'Battery' },
  { name: 'Zap', label: 'Charger' },
  { name: 'Cable', label: 'Cable' },
  { name: 'Headphones', label: 'Audio / Neckband' },
  { name: 'Bluetooth', label: 'Bluetooth / TWS' },
  { name: 'Speaker', label: 'Speaker' },
  { name: 'Package', label: 'Accessories' },
  { name: 'Wrench', label: 'Repairing / Parts' },
  { name: 'Cpu', label: 'Software / FRP' },
  { name: 'Watch', label: 'Smart Watch' },
  { name: 'Camera', label: 'Camera / Lens' },
  { name: 'MemoryStick', label: 'Storage / SD' },
  { name: 'Layers', label: 'General' }
];

export const CATEGORY_GRADIENT_CHOICES = [
  { from: '#5B8DEF', to: '#2DD4BF', label: 'Ocean Mint' },
  { from: '#06B6D4', to: '#3B82F6', label: 'Cyan Blue' },
  { from: '#22C55E', to: '#10B981', label: 'Emerald Power' },
  { from: '#F59E0B', to: '#EF4444', label: 'Sunset Fire' },
  { from: '#A855F7', to: '#EC4899', label: 'Cosmic Magenta' },
  { from: '#10B981', to: '#14B8A6', label: 'Teal Aurora' },
  { from: '#6366F1', to: '#8B5CF6', label: 'Indigo Pulse' },
  { from: '#0EA5E9', to: '#6366F1', label: 'Sky Software' },
  { from: '#EC4899', to: '#F43F5E', label: 'Rose Glow' }
];

interface CategoryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  products: Product[];
  onAddCategory: (
    name: string,
    icon: string,
    gradientFrom: string,
    gradientTo: string,
    onCloudError?: (errorMessage: string) => void,
    options?: { subTags?: string[]; isServiceOnly?: boolean }
  ) => Promise<{ category: Category; cloudSynced: boolean; queuedOffline: boolean; cloudError?: string } | null>;
  onUpdateCategory: (
    key: string,
    updatedFields: Partial<Category>,
    onCloudError?: (errorMessage: string) => void
  ) => Promise<{ cloudSynced: boolean; queuedOffline: boolean; cloudError?: string }>;
  onDeleteCategory: (key: string, moveTargetKey?: string) => void;
  onOpenSubTags?: (category: Category) => void;
}

export const CategoryManagerModal: React.FC<CategoryManagerModalProps> = ({
  isOpen,
  onClose,
  categories,
  products,
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  onOpenSubTags
}) => {
  const { notify, confirmAction } = useAppDialog();
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('Package');
  const [gradientIdx, setGradientIdx] = useState(0);
  const [isServiceOnly, setIsServiceOnly] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Move-items-before-delete prompt state
  const [pendingDeleteCat, setPendingDeleteCat] = useState<Category | null>(null);
  const [moveTargetKey, setMoveTargetKey] = useState<string>('');

  useModalBackHandler(isOpen, onClose, 'category-manager');

  const itemCountByCategory = useMemo(() => {
    const map = new Map<string, number>();
    products.forEach((p) => {
      map.set(p.categoryKey, (map.get(p.categoryKey) || 0) + 1);
    });
    return map;
  }, [products]);

  if (!isOpen) return null;

  const resetForm = () => {
    setEditingKey(null);
    setName('');
    setIcon('Package');
    setGradientIdx(0);
    setIsServiceOnly(false);
  };

  const startEdit = (cat: Category) => {
    setPendingDeleteCat(null);
    setEditingKey(cat.key);
    setName(cat.name);
    setIcon(cat.icon || 'Layers');
    const idx = CATEGORY_GRADIENT_CHOICES.findIndex(
      (g) => g.from.toLowerCase() === (cat.gradientFrom || '').toLowerCase()
    );
    setGradientIdx(idx >= 0 ? idx : 0);
    setIsServiceOnly(Boolean(cat.isServiceOnly));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || isSaving) return;

    const grad = CATEGORY_GRADIENT_CHOICES[gradientIdx] || CATEGORY_GRADIENT_CHOICES[0];
    setIsSaving(true);
    try {
      let cloudErrNotified = false;
      const handleCloudErr = (msg: string) => {
        if (!cloudErrNotified) {
          cloudErrNotified = true;
          notify(`Saved locally, cloud sync warning: ${msg}`, 'warning');
        }
      };

      if (editingKey) {
        const res = await onUpdateCategory(
          editingKey,
          {
            name: trimmed,
            icon,
            gradientFrom: grad.from,
            gradientTo: grad.to,
            isServiceOnly
          },
          handleCloudErr
        );
        if (res?.cloudError) {
          handleCloudErr(res.cloudError);
        } else {
          notify(`Category "${trimmed}" updated across inventory & POS!`, 'success');
        }
        resetForm();
      } else {
        const res = await onAddCategory(
          trimmed,
          icon,
          grad.from,
          grad.to,
          handleCloudErr,
          { isServiceOnly }
        );
        if (res?.category) {
          if (res.cloudError) {
            handleCloudErr(res.cloudError);
          } else {
            notify(`Category "${res.category.name}" created & synced!`, 'success');
          }
          resetForm();
        }
      }
    } catch (err: any) {
      notify(err?.message || 'Failed to save category.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteRequest = async (cat: Category) => {
    if (categories.length <= 1) {
      notify('At least one category must remain in the shop.', 'warning');
      return;
    }

    const itemCount = itemCountByCategory.get(cat.key) || 0;
    if (itemCount > 0) {
      // Prevent accidental deletion: prompt Owner to choose where to move items first
      const fallbackTarget =
        categories.find((c) => c.key === 'other' && c.key !== cat.key)?.key ||
        categories.find((c) => c.key !== cat.key)?.key ||
        '';
      setPendingDeleteCat(cat);
      setMoveTargetKey(fallbackTarget);
      return;
    }

    const ok = await confirmAction({
      title: 'Delete Unused Category?',
      message: `"${cat.name}" has 0 items. Delete this category permanently?`,
      confirmLabel: 'Delete Category',
      destructive: true
    });
    if (!ok) return;

    onDeleteCategory(cat.key);
    if (editingKey === cat.key) resetForm();
    notify(`Category "${cat.name}" deleted.`, 'success');
  };

  const handleConfirmMoveAndDelete = () => {
    if (!pendingDeleteCat || !moveTargetKey) return;
    const count = itemCountByCategory.get(pendingDeleteCat.key) || 0;
    const targetCat = categories.find((c) => c.key === moveTargetKey);
    onDeleteCategory(pendingDeleteCat.key, moveTargetKey);
    if (editingKey === pendingDeleteCat.key) resetForm();
    notify(
      `Moved ${count} item${count === 1 ? '' : 's'} to "${targetCat?.name || 'target'}" and deleted "${pendingDeleteCat.name}".`,
      'success'
    );
    setPendingDeleteCat(null);
    setMoveTargetKey('');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#0D1320]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#5B8DEF] to-[#2DD4BF] flex items-center justify-center shrink-0">
              <Layers size={16} className="text-[#0F1117]" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-slate-900 dark:text-white text-sm sm:text-base truncate">
                Manage Categories (Owner)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Add custom categories, rename safely, manage sub-tags, or move items before deleting
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* MOVE-BEFORE-DELETE SAFETY GUARD PANEL */}
          {pendingDeleteCat && (
            <div className="bg-amber-50 dark:bg-amber-500/10 border-2 border-amber-300 dark:border-amber-500/40 rounded-xl p-3.5 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                    Cannot Delete "{pendingDeleteCat.name}" Directly — {itemCountByCategory.get(pendingDeleteCat.key) || 0} Items Inside!
                  </p>
                  <p className="text-[11px] text-amber-800 dark:text-amber-300/90 mt-0.5">
                    To prevent accidental data loss, pick a destination category to move all existing items into before deleting:
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <select
                  value={moveTargetKey}
                  onChange={(e) => setMoveTargetKey(e.target.value)}
                  className="flex-1 bg-white dark:bg-[#090D16] border border-amber-300 dark:border-amber-500/40 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                >
                  {categories
                    .filter((c) => c.key !== pendingDeleteCat.key)
                    .map((c) => (
                      <option key={c.key} value={c.key}>
                        Move items to: {c.name}
                      </option>
                    ))}
                </select>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingDeleteCat(null)}
                    className="px-3 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmMoveAndDelete}
                    disabled={!moveTargetKey}
                    className="px-3 py-2 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <ArrowRight size={13} />
                    <span>Move &amp; Delete</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* EXISTING CATEGORIES LIST */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 font-bold">
                Active Master Categories ({categories.length})
              </span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                Renaming updates all linked items automatically
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
              {categories.map((cat) => {
                const count = itemCountByCategory.get(cat.key) || 0;
                const tagCount = (cat.subTags || []).length;
                const isEditingThis = editingKey === cat.key;
                return (
                  <div
                    key={cat.key}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-all ${
                      isEditingThis
                        ? 'bg-blue-50/70 dark:bg-blue-500/10 border-blue-400 dark:border-blue-500/60'
                        : 'bg-slate-50 dark:bg-[#090D16] border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0 shadow-xs"
                        style={{
                          background: `linear-gradient(135deg, ${cat.gradientFrom}, ${cat.gradientTo})`
                        }}
                      >
                        <CategoryIcon name={cat.icon} size={15} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {cat.name}
                          </p>
                          {cat.isServiceOnly && (
                            <span className="text-[8px] font-mono font-bold px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 shrink-0">
                              SERVICE
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          {count} items · {tagCount} tag{tagCount === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {onOpenSubTags && !cat.isServiceOnly && (
                        <button
                          type="button"
                          onClick={() => onOpenSubTags(cat)}
                          className="p-1.5 rounded-lg bg-white dark:bg-[#111827] hover:bg-teal-50 dark:hover:bg-teal-500/15 border border-slate-200 dark:border-slate-800 text-teal-700 dark:text-teal-300 transition-colors cursor-pointer"
                          title={`Manage Sub-Tags for ${cat.name}`}
                        >
                          <Tag size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => startEdit(cat)}
                        className="p-1.5 rounded-lg bg-white dark:bg-[#111827] hover:bg-blue-50 dark:hover:bg-blue-500/15 border border-slate-200 dark:border-slate-800 text-blue-600 dark:text-blue-400 transition-colors cursor-pointer"
                        title={`Edit / Rename ${cat.name}`}
                      >
                        <Edit3 size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRequest(cat)}
                        className="p-1.5 rounded-lg bg-white dark:bg-[#111827] hover:bg-rose-50 dark:hover:bg-rose-500/15 border border-slate-200 dark:border-slate-800 text-rose-600 dark:text-rose-400 transition-colors cursor-pointer"
                        title={
                          count > 0
                            ? `Move ${count} items before deleting`
                            : `Delete "${cat.name}"`
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* CREATE / EDIT CATEGORY FORM */}
          <form
            onSubmit={handleSubmit}
            className="bg-slate-50 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <span className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                {editingKey ? <Edit3 size={13} /> : <Plus size={14} />}
                {editingKey ? 'Edit Category' : 'Add New Custom Main Category'}
              </span>
              {editingKey && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                  Category Name *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Smart Watches, Refurbished Phones..."
                  maxLength={80}
                  required
                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex flex-col justify-end">
                <label className="flex items-center gap-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isServiceOnly}
                    onChange={(e) => setIsServiceOnly(e.target.checked)}
                    className="accent-[#2DD4BF]"
                  />
                  <span className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                    Service-only (zero stock deduction)
                  </span>
                </label>
              </div>
            </div>

            {/* Icon Picker */}
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                Choose Icon
              </label>
              <div className="grid grid-cols-5 sm:grid-cols-8 gap-1.5">
                {CATEGORY_ICON_CHOICES.map((ico) => (
                  <button
                    key={ico.name}
                    type="button"
                    onClick={() => setIcon(ico.name)}
                    title={ico.label}
                    className={`p-2 rounded-lg flex items-center justify-center border transition-all cursor-pointer ${
                      icon === ico.name
                        ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                        : 'bg-white dark:bg-[#111827] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-blue-400'
                    }`}
                  >
                    <CategoryIcon name={ico.name} size={15} />
                  </button>
                ))}
              </div>
            </div>

            {/* Gradient Color Picker */}
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                Choose Color Theme
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                {CATEGORY_GRADIENT_CHOICES.map((g, i) => (
                  <button
                    key={g.label}
                    type="button"
                    onClick={() => setGradientIdx(i)}
                    title={g.label}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                      gradientIdx === i
                        ? 'ring-2 ring-blue-500 ring-offset-2 ring-offset-white dark:ring-offset-[#090D16] scale-110'
                        : 'hover:scale-105'
                    }`}
                    style={{ background: `linear-gradient(135deg, ${g.from}, ${g.to})` }}
                  >
                    {gradientIdx === i && <Check size={13} className="text-white stroke-[3]" />}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={!name.trim() || isSaving}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#5B8DEF] to-[#2DD4BF] text-[#0F1117] font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? (
                <span>Saving &amp; Syncing...</span>
              ) : editingKey ? (
                <>
                  <Check size={14} />
                  <span>Save Category Changes</span>
                </>
              ) : (
                <>
                  <Plus size={14} />
                  <span>Create Category</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
