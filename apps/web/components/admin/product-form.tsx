"use client";

import { useEffect, useRef, useState } from "react";

import { Field, FormError } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";
import type { Category, CategoryDetail, ProductDetail } from "@/lib/types";

export function ProductForm({ categories, onCreated }: { categories: Category[]; onCreated: (p: ProductDetail) => void }) {
  const [categorySlug, setCategorySlug] = useState("");
  const [detail, setDetail] = useState<CategoryDetail | null>(null);
  const [attrs, setAttrs] = useState<Record<string, string>>({});
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const flat = categories.flatMap((c) => [c, ...c.children]);

  useEffect(() => {
    if (!categorySlug) return;
    api<CategoryDetail>(`/categories/${categorySlug}`).then((d) => {
      setDetail(d);
      setAttrs({});
    });
  }, [categorySlug]);

  async function suggestFromPhoto(file: File) {
    if (!detail) {
      setAiStatus("Choose a category first.");
      return;
    }
    setAiBusy(true);
    setAiStatus("Analysing photo…");
    try {
      const form = new FormData();
      form.append("category_id", String(detail.id));
      form.append("file", file);
      const res = await api<{
        predictions: Record<string, { value_slug: string; value: string; confidence: number }>;
        warnings: string[];
      }>("/admin/ai/predict-attributes", { form });
      setAttrs((prev) => ({
        ...prev,
        ...Object.fromEntries(Object.entries(res.predictions).map(([k, v]) => [k, v.value_slug])),
      }));
      const found = Object.entries(res.predictions)
        .map(([k, v]) => `${k} ${v.value} (${Math.round(v.confidence * 100)}% sure)`)
        .join(", ");
      setAiStatus(
        (found ? `Suggested: ${found}. Please check them.` : "No attributes could be suggested from this photo.") +
          (res.warnings.length ? ` Photo notes: ${res.warnings.join(" ")}` : ""),
      );
    } catch (err) {
      setAiStatus(errorMessage(err));
    } finally {
      setAiBusy(false);
    }
  }

  async function draftDescription() {
    const name = nameRef.current?.value.trim();
    if (!detail || !name) {
      setAiStatus("Enter a name and choose a category first.");
      return;
    }
    setAiBusy(true);
    setAiStatus("Writing a draft description…");
    try {
      const named = Object.fromEntries(
        detail.attributes
          .filter(({ attribute }) => attrs[attribute.slug])
          .map(({ attribute }) => [
            attribute.name,
            attribute.values.find((v) => v.slug === attrs[attribute.slug])?.value ?? attrs[attribute.slug],
          ]),
      );
      const res = await api<{ description: string }>("/admin/ai/generate-description", {
        body: { name, category_id: detail.id, attributes: named },
      });
      setDescription(res.description);
      setAiStatus("Draft description added. AI drafts can include details that aren't true, so please check and edit it.");
    } catch (err) {
      setAiStatus(errorMessage(err));
    } finally {
      setAiBusy(false);
    }
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    if (!detail) {
      setError("Choose a category.");
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const product = await api<ProductDetail>("/admin/products", {
        body: {
          category_id: detail.id,
          name: data.get("name"),
          description: description || null,
          price: data.get("price"),
          stock_quantity: Number(data.get("stock_quantity") || 0),
          is_published: data.get("is_published") === "on",
          attributes: Object.fromEntries(Object.entries(attrs).filter(([, v]) => v)),
        },
      });
      form.reset();
      setDescription("");
      setAttrs({});
      onCreated(product);
    } catch (err) {
      setError(errorMessage(err));
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4" aria-labelledby="new-product-heading">
      <h2 id="new-product-heading" className="text-2xl font-extrabold">Add a product</h2>
      <FormError ref={errorRef} message={error} />
      <div>
        <label htmlFor="np-category" className="block font-medium">Category <span aria-hidden="true" className="text-destructive">*</span></label>
        <select id="np-category" required value={categorySlug} onChange={(e) => setCategorySlug(e.target.value)}
          className="h-11 w-full rounded-lg border border-input shadow-sm bg-card px-2">
          <option value="">Choose a category</option>
          {flat.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
        </select>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Name" name="name" required className="sm:col-span-3" ref={nameRef} />
        <Field label="Price (₹)" name="price" type="number" min={1} step="0.01" required />
        <Field label="Stock" name="stock_quantity" type="number" min={0} defaultValue={0} />
      </div>
      <fieldset className="rounded-lg border border-input shadow-sm bg-card p-4 space-y-2">
        <legend className="px-1 font-medium">AI assistance</legend>
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="np-photo" className="text-sm">Suggest attributes from a photo</label>
          <input id="np-photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={aiBusy}
            onChange={(e) => e.target.files?.[0] && suggestFromPhoto(e.target.files[0])} className="text-sm" />
          <Button type="button" variant="outline" size="sm" disabled={aiBusy} onClick={draftDescription}>
            Draft description
          </Button>
        </div>
        <p role="status" className="text-sm text-muted-foreground">{aiStatus}</p>
      </fieldset>
      <div>
        <label htmlFor="np-desc" className="block font-medium">Description</label>
        <textarea id="np-desc" rows={4} value={description} onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded-lg border border-input shadow-sm bg-card p-3" />
      </div>
      {detail && detail.attributes.length > 0 && (
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="font-medium mb-2">Attributes</legend>
          {detail.attributes.map(({ attribute, is_required }) => (
            <div key={attribute.slug}>
              <label htmlFor={`np-${attribute.slug}`} className="block text-sm font-medium">
                {attribute.name}{is_required && <span aria-hidden="true" className="text-destructive"> *</span>}
                {is_required && <span className="sr-only"> (required to publish)</span>}
              </label>
              <select id={`np-${attribute.slug}`} value={attrs[attribute.slug] ?? ""}
                onChange={(e) => setAttrs((p) => ({ ...p, [attribute.slug]: e.target.value }))}
                className="h-12 w-full rounded-lg border border-input shadow-sm bg-card px-2">
                <option value="">Not set</option>
                {attribute.values.map((v) => <option key={v.slug} value={v.slug}>{v.value}</option>)}
              </select>
            </div>
          ))}
        </fieldset>
      )}
      <div className="flex items-center gap-2">
        <input id="np-publish" name="is_published" type="checkbox" className="size-5" />
        <label htmlFor="np-publish">Publish immediately</label>
      </div>
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Create product"}</Button>
    </form>
  );
}
