"use client";

import { FileImage, X, ZoomIn, ZoomOut } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import { messages, type Locale } from "@/lib/messages";

export function InvoiceViewer({ id, revision, number, locale, details, verification }: {
  id: string;
  revision: number;
  number: number;
  locale: Locale;
  details: { label: string; value: string }[];
  verification?: ReactNode;
}) {
  const t = messages[locale];
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [image, setImage] = useState<"loading" | "ready" | "error">("loading");
  const url = `/api/supply/${id}/invoice?v=${revision}`;
  const title = `${t.supplyInvoice} #${number}`;

  return (
    <>
      <button className="invoice-trigger button-secondary" ref={trigger} type="button" aria-label={title}
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}>
        <span className="invoice-thumbnail">
          {/* The secure invoice endpoint requires the user's session cookie. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="" loading="lazy" width={48} height={40} />
        </span>
        <span>{t.supplyInvoice}</span>
      </button>
      <dialog className="route-dialog invoice-dialog" ref={dialog} aria-labelledby={heading}
        onClose={() => {
          setOpen(false);
          setZoom(false);
          setImage("loading");
          trigger.current?.focus({ preventScroll: true });
        }}>
        <header className="route-dialog-header">
          <h2 id={heading}>{title}</h2>
          <div className="invoice-view-controls">
            <button className="dialog-close" type="button" disabled={image !== "ready"}
              aria-label={zoom ? t.fitInvoice : t.zoomInvoice} title={zoom ? t.fitInvoice : t.zoomInvoice}
              onClick={() => setZoom(!zoom)}>
              {zoom ? <ZoomOut size={20} aria-hidden="true" /> : <ZoomIn size={20} aria-hidden="true" />}
            </button>
            <button className="dialog-close" type="button" autoFocus aria-label={t.close} onClick={() => dialog.current?.close()}>
              <X size={20} aria-hidden="true" />
            </button>
          </div>
        </header>
        {open && <div className="route-dialog-body invoice-review">
          <div className="invoice-image-stage" aria-busy={image === "loading"} data-zoom={zoom}>
            {image === "loading" && <p className="field-help" role="status">{t.invoiceLoading}</p>}
            {image === "error" && <p className="form-error" role="alert"><FileImage size={20} aria-hidden="true" /> {t.invoiceLoadFailed}</p>}
            {image !== "error" && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={title} onLoad={() => setImage("ready")} onError={() => setImage("error")} />
            )}
          </div>
          {verification && <div className="invoice-verification">
            <dl>{details.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            {image === "ready" && verification}
          </div>}
        </div>}
      </dialog>
    </>
  );
}
