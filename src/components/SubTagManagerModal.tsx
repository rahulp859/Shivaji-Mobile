import React, { useMemo, useState } from 'react';
import { Category, Product } from '../types';
import { CategoryIcon } from './CategoryIcon';
import { useAppDialog } from './AppDialogProvider';
import { X, Plus, Edit3, Trash2, Check, Tag } from 'lucide-react';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

interface SubTagManagerModalProps {
  category: Category | null;
  products: Product[];
  onClose: () => void;
  onAddSubTag: (categoryKey: string, tag: string) => Promise<boolean>;
  onRenameSubTag: (categoryKey: string, oldTag: string, newTag: string) => Promise<number>;
  onDeleteSubTag: (categoryKey: string, tag: string) => Promise<number>;
}

export const SubTagManagerModal: React.FC<SubTagManagerModalProps> = ({
  category,
  products,
  onClose,
  onAddSubTag,
  onRenameSubTag,
  onDeleteSubTag
}) => {
  const { notify, confirmAction } = useAppDialog();
  const [newTag, setNewTag] = useState('');
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [isBusy, setIsBusy] = useState(false);

  const countByTag = useMemo(() => {
    const map = new Map<string, number>();
    if (!category) return map;
    products
      .filter((p) => p.categoryKey === category.key && p.subTag)
      .forEach((p) => {
        const key = (p.subTag || '').toLowerCase();
        map.set(key, (map.get(key) || 0) + 1);
      });
    return map;
  }, [category, products]);

  useModalBackHandler(Boolean(category), onClose, 'subtag-manager');

  if (!category) return null;

  const subTags = Array.isArray(category.subTags) ? category.subTags : [];

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTag.trim();
    if (!trimmed || isBusy) return;
    if (subTags.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      notify(`Tag "${trimmed}" already exists in ${category.name}.`, 'warning');
      return;
    }
    setIsBusy(true);
    try {
      const ok = await onAddSubTag(category.key, trimmed);
      if (ok) {
        setNewTag('');
        notify(`Added sub-tag "${trimmed}" to ${category.name}.`, 'success');
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleCommitRename = async (oldTag: string) => {
    const trimmed = editingValue.trim();
    if (!trimmed || trimmed === oldTag || isBusy) {
      setEditingTag(null);
      return;
    }
    setIsBusy(true);
    try {
      const updatedCount = await onRenameSubTag(category.key, oldTag, trimmed);
      setEditingTag(null);
      setEditingValue('');
      notify(
        updatedCount > 0
          ? `Renamed "${oldTag}" → "${trimmed}" & updated ${updatedCount} item${updatedCount === 1 ? '' : 's'}!`
          : `Renamed sub-tag "${oldTag}" → "${trimmed}".`,
        'success'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleDelete = async (tag: string) => {
    if (isBusy) return;
    const usedCount = countByTag.get(tag.toLowerCase()) || 0;
    const ok = await confirmAction({
      title: 'Delete Sub-Tag?',
      message:
        usedCount > 0
          ? `Remove "${tag}" from ${category.name}? ${usedCount} item${usedCount === 1 ? '' : 's'} using this tag will stay in ${category.name} with the tag cleared.`
          : `Delete sub-tag "${tag}" from ${category.name}?`,
      confirmLabel: 'Delete Tag',
      destructive: true
    });
    if (!ok) return;

    setIsBusy(true);
    try {
      await onDeleteSubTag(category.key, tag);
      notify(`Removed sub-tag "${tag}".`, 'success');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden animate-fadeIn"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#0D1320]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
              style={{
                background: `linear-gradient(135deg, ${category.gradientFrom}, ${category.gradientTo})`
              }}
            >
              <CategoryIcon name={category.icon} size={15} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-slate-900 dark:text-white text-sm truncate">
                Manage Sub-Tags · {category.name}
              </h3>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Add, rename (auto-updates items), or remove filter chips
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <X size={17} />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* Add New Sub-Tag Form */}
          <form onSubmit={handleAdd} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Tag
                size={13}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="New sub-tag (e.g. Type-C Cable, Neckband...)"
                maxLength={60}
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={!newTag.trim() || isBusy}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#5B8DEF] to-[#2DD4BF] text-[#0F1117] font-bold text-xs flex items-center gap-1 active:scale-95 transition-transform disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Plus size={14} />
              <span>Add</span>
            </button>
          </form>

          {/* Existing Sub-Tags List */}
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {subTags.length === 0 ? (
              <div className="text-center py-6 px-4 bg-slate-50 dark:bg-[#090D16] rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No sub-tags added for <strong>{category.name}</strong> yet.
                </p>
                <p className="text-[10px] text-slate-400 mt-1">
                  Add tags above to enable 1-tap horizontal filter chips!
                </p>
              </div>
            ) : (
              subTags.map((tag) => {
                const count = countByTag.get(tag.toLowerCase()) || 0;
                const isEditing = editingTag === tag;
                return (
                  <div
                    key={tag}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800"
                  >
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 flex-1">
                        <input
                          type="text"
                          value={editingValue}
                          onChange={(e) => setEditingValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleCommitRename(tag);
                            } else if (e.key === 'Escape') {
                              setEditingTag(null);
                            }
                          }}
                          autoFocus
                          maxLength={60}
                          className="flex-1 bg-white dark:bg-[#111827] border border-blue-500 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleCommitRename(tag)}
                          disabled={isBusy}
                          className="p-1.5 rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 cursor-pointer"
                          title="Save Rename"
                        >
                          <Check size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTag(null)}
                          className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                          title="Cancel"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {tag}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                            {count} item{count === 1 ? '' : 's'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTag(tag);
                              setEditingValue(tag);
                            }}
                            className="p-1.5 rounded-lg bg-white dark:bg-[#111827] hover:bg-blue-50 dark:hover:bg-blue-500/15 border border-slate-200 dark:border-slate-800 text-blue-600 dark:text-blue-400 cursor-pointer"
                            title="Rename Sub-Tag"
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(tag)}
                            className="p-1.5 rounded-lg bg-white dark:bg-[#111827] hover:bg-rose-50 dark:hover:bg-rose-500/15 border border-slate-200 dark:border-slate-800 text-rose-600 dark:text-rose-400 cursor-pointer"
                            title="Delete Sub-Tag"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
