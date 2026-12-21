"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Dropdown } from "@/app/ui/dropdown";
import { parseQuantity, quantityField, units, type Unit } from "@/lib/quantity";
import { messages, type Locale } from "@/lib/messages";
import { transportFieldMaxLength, transportFields, movementKinds, productName, productUrl, type Movement, type Product } from "@/lib/warehouse";
import { ConversionField, DestinationFields } from "./stock-fields";
import { changeMovement, createMovement, createOpeningStock, deleteProduct, saveProduct, saveStockMinimum } from "./actions";

type Details = Pick<Product, "_id" | "name" | "revision" | "unit">;
type EditableMovement = Pick<Movement, "id" | "kind" | "quantity" | "opening" | "note" | "destination" | "entered" | "transport">;

function TargetFields({ id, revision, page }: { id: string; revision?: number; page?: number }) {
  return <>
    <input type="hidden" name="id" value={id} />
    {revision !== undefined && <input type="hidden" name="revision" value={revision} />}
    {page !== undefined && <input type="hidden" name="page" value={page} />}
  </>;
}

export function ProductForm({ locale, closeUrl, product }: {
  locale: Locale; closeUrl: string; product: Details;
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(saveProduct, {});
  const [name, setName] = useState(product.name);

  return (
    <form action={action} className="account-panel worker-form" aria-busy={pending}>
      <TargetFields id={product._id} revision={product.revision} />
      <div className="setting-row">
        <label htmlFor="stock-product-name">{t.productName}</label>
        <input id="stock-product-name" name="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} />
      </div>
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.save}</button>
      </div>
    </form>
  );
}

export function StockMinimumForm({ locale, product, page, closeUrl }: {
  locale: Locale; product: Pick<Product, "_id" | "name" | "threshold" | "unit">; page: number; closeUrl: string;
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(saveStockMinimum, {});
  const unit = product.unit ?? "pieces";
  const [value, setValue] = useState(product.threshold === undefined ? "" : quantityField(product.threshold, unit));

  return (
    <form action={action} className="account-panel worker-form" aria-busy={pending}>
      <TargetFields id={product._id} page={page} />
      <input type="hidden" name="previousMinimum" value={product.threshold ?? ""} />
      <div className="setting-row">
        <label htmlFor="stock-threshold">{t.lowThreshold} ({t[unit]})</label>
        <div className="field">
          <input id="stock-threshold" name="threshold" type="number" value={value}
            onChange={(event) => setValue(event.target.value)} min={0} max={1000000}
            step={unit === "pieces" ? 1 : 0.001} required aria-describedby="stock-threshold-help" />
          <p className="field-help" id="stock-threshold-help">{t.minimumHelp}</p>
        </div>
      </div>
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.save}</button>
      </div>
    </form>
  );
}

export function OpeningStockForm({ locale, id, factoryId, closeUrl }: {
  locale: Locale; id: string; factoryId?: string; closeUrl: string;
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(createOpeningStock, {});
  const [movementId] = useState(id);
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState<Unit>("pieces");

  return <form action={action} className="account-panel worker-form" aria-busy={pending}>
    {factoryId && <input type="hidden" name="factoryId" value={factoryId} />}
    <input type="hidden" name="movementId" value={movementId} />
    <p className="field-help">{t.openingStockHelp}</p>
    <div className="setting-row">
      <label htmlFor="opening-product">{t.productName}</label>
      <input id="opening-product" name="name" value={name} onChange={event => setName(event.target.value)} maxLength={120} required />
    </div>
    <div className="setting-row">
      <label htmlFor="opening-unit">{t.unit}</label>
      <Dropdown id="opening-unit" name="unit" label={t.unit} value={unit} onChange={value => setUnit(value as Unit)}
        options={units.map(value => ({ value, label: t[value] }))} />
    </div>
    <div className="setting-row">
      <label htmlFor="opening-quantity">{t.quantity}</label>
      <input id="opening-quantity" name="quantity" type="number" value={quantity} onChange={event => setQuantity(event.target.value)}
        min={unit === "pieces" ? 1 : 0.001} max={1000000} step={unit === "pieces" ? 1 : 0.001} required />
    </div>
    {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
    <div className="account-actions">
      <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
      <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.save}</button>
    </div>
  </form>;
}

type MovementFormProps = { locale: Locale; id: string; closeUrl: string; factoryId?: string } & (
  | { product: Details; movement: EditableMovement; page: number; suggestedProducts?: never }
  | { product?: Details; movement?: undefined; page?: undefined; suggestedProducts?: { name: string; unit?: Unit }[] }
);

export function MovementForm({ locale, id, closeUrl, product, movement, page, suggestedProducts, factoryId }: MovementFormProps) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(movement ? changeMovement : createMovement, {});
  const [name, setName] = useState(product?.name ?? "");
  const [movementId] = useState(id);
  const [kind, setKind] = useState<string>(movement?.kind ?? "receipt");
  const [selectedUnit, setUnit] = useState<Unit | undefined>(movement?.entered?.unit);
  const matchingProduct = suggestedProducts?.find((item) => productName(item.name)?.nameKey === productName(name)?.nameKey);
  const existingUnit = product ? product.unit ?? "pieces" : matchingProduct ? matchingProduct.unit ?? "pieces" : undefined;
  const chooseStockUnit = !existingUnit && Boolean(productName(name)) && kind === "receipt";
  const [initialStockUnit, setInitialStockUnit] = useState<Unit | undefined>();
  const unit = selectedUnit ?? existingUnit ?? "pieces";
  const stockUnit = existingUnit ?? (chooseStockUnit ? initialStockUnit : undefined);
  const [quantity, setQuantity] = useState(movement
    ? quantityField(movement.entered?.quantity ?? movement.quantity, movement.entered?.unit ?? product?.unit) : "");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    startTransition(() => action(form));
  }

  return (
    <form action={action} onSubmit={submit} className="account-panel worker-form" aria-busy={pending}>
      {!movement && product && <input type="hidden" name="stockProductId" value={product._id} />}
      {movement && product && <TargetFields id={product._id} revision={product.revision} page={page} />}
      {factoryId && <input type="hidden" name="factoryId" value={factoryId} />}
      <input type="hidden" name="movementId" value={movementId} />
      {movement && <input type="hidden" name="operation" value="update" />}
      <div className="setting-row">
        <label htmlFor="movement-product">{t.productName}</label>
        <input id="movement-product" name="name" value={name} onChange={(event) => { setName(event.target.value); setUnit(undefined); setInitialStockUnit(undefined); }}
          list={suggestedProducts?.length ? "movement-product-names" : undefined} readOnly={Boolean(product)} required maxLength={120} />
        {suggestedProducts?.length ? (
          <datalist id="movement-product-names">{suggestedProducts.map(({ name }) => <option key={name} value={name} />)}</datalist>
        ) : null}
      </div>
      {movement?.opening ? <>
        <input type="hidden" name="kind" value="receipt" />
        <input type="hidden" name="unit" value={unit} />
        <p className="field-help">{t.openingStock} · {t[unit]}</p>
      </> : <>
        <div className="setting-row">
          <label htmlFor="movement-kind">{t.movementKind}</label>
          <Dropdown id="movement-kind" name="kind" value={kind} onChange={setKind}
            options={movementKinds.map((value) => ({ value, label: t[value] }))} />
        </div>
        <div className="setting-row">
          <label htmlFor="movement-unit">{t.unit}</label>
          <Dropdown id="movement-unit" name="unit" value={unit} onChange={(value) => setUnit(value as Unit)}
            options={units.map((value) => ({ value, label: t[value] }))} />
        </div>
      </>}
      <div className="setting-row">
        <label htmlFor="movement-quantity">{t.quantity}</label>
        <input id="movement-quantity" type="number" name="quantity" value={quantity}
          onChange={(event) => setQuantity(event.target.value)} min={unit === "pieces" ? 1 : 0.001} max={1000000} step={unit === "pieces" ? 1 : 0.001} required />
      </div>
      {!movement?.opening && <div className="setting-row">
        <label htmlFor="movement-note">{t.requestNote}</label>
        <textarea id="movement-note" name="note" maxLength={500} defaultValue={movement?.note} rows={3} />
      </div>}
      {chooseStockUnit && <div className="setting-row">
        <label htmlFor="initial-stock-unit">{t.stockUnit}</label>
        <Dropdown id="initial-stock-unit" value={initialStockUnit ?? unit} onChange={(value) => setInitialStockUnit(value as Unit)}
          options={units.map((value) => ({ value, label: t[value] }))} />
      </div>}
      {stockUnit && unit !== stockUnit && <div className="setting-row" key={`${name}-${unit}-${stockUnit}`}>
        <span className="worker-label">{t.convertToStock}</span>
        <ConversionField locale={locale} unit={unit} stockUnit={stockUnit} quantity={parseQuantity(quantity, unit)}
          onQuantityChange={setQuantity} initial={movement?.entered?.unit === unit ? movement.entered.factor : undefined} />
      </div>}
      {!movement?.opening && <>
        <div className="setting-row">
          <span className="worker-label">{t.registrationNumber}</span>
          <span className="field-help">{movement ? movement.transport?.registrationNumber ?? "—" : t.registrationAutomatic}</span>
        </div>
        {transportFields.filter(key => key !== "registrationNumber").map(key => <div key={key} className="setting-row">
          <label htmlFor={`movement-${key}`}>{t[key]}</label>
          <input id={`movement-${key}`} name={key} maxLength={transportFieldMaxLength[key]} defaultValue={movement?.transport?.[key]} />
        </div>)}
      </>}
      {kind === "issue" && <DestinationFields locale={locale} initial={movement?.destination} />}
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        {movement && product && <Link href={productUrl(product._id, `delete-${movement.id}`, page)} replace scroll={false}
          className="button-link button-secondary button-danger">{t.deleteMovement}</Link>}
        <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.save}</button>
      </div>
    </form>
  );
}

export function StockDelete({ locale, product, page, movement }: {
  locale: Locale; product: Details; page: number; movement?: EditableMovement;
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(movement ? changeMovement : deleteProduct, {});
  return (
    <form action={action} className="account-panel worker-form" aria-busy={pending}>
      <TargetFields id={product._id} revision={product.revision} page={page} />
      {movement && <><input type="hidden" name="movementId" value={movement.id} /><input type="hidden" name="operation" value="remove" /></>}
      <p className="worker-confirm">{movement ? t.confirmMovementDelete : t.confirmProductDelete}</p>
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link href={productUrl(product._id, movement?.id, page)} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" disabled={pending} className="button-secondary button-danger">{movement ? t.deleteMovement : t.deleteProduct}</button>
      </div>
    </form>
  );
}
