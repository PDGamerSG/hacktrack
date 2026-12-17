"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, ExternalLink, X } from "lucide-react";

/**
 * A picture thumbnail that opens the full image in a popup over the page, not in a new tab.
 * The popup is a native modal <dialog>: Esc closes it, focus stays inside it, and a click
 * outside the picture closes it too.
 */
export function ImageLightbox({
  src,
  alt,
  className = "row-image",
  title = "View the image",
}: {
  src: string;
  alt: string;
  className?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    // Back to the thumbnail, where keyboard users left off. Wait a frame: until the popup
    // unmounts, the page behind it is inert and cannot take focus.
    requestAnimationFrame(() =>
      trigger.current?.focus({ preventScroll: true }),
    );
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={`lightbox-trigger ${className}`}
        onClick={() => setOpen(true)}
        title={title}
        aria-haspopup="dialog"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- private API image or local preview */}
        <img src={src} alt={alt} loading="lazy" />
      </button>
      {/* A portal keeps the popup out of forms and draggable cards, so their handlers never see its clicks. */}
      {open &&
        createPortal(
          <LightboxDialog src={src} alt={alt} onClose={close} />,
          document.body,
        )}
    </>
  );
}

function LightboxDialog({
  src,
  alt,
  onClose,
}: {
  src: string;
  alt: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  // No cleanup that calls close(): its close event would unmount the popup on React's dev
  // double-run. Taking the dialog out of the page already ends the modal state.
  useEffect(() => {
    const node = dialog.current;
    if (!node || node.open) return;
    node.showModal();
    // showModal() focuses the first control; Close is the safer place to start.
    node.querySelector<HTMLButtonElement>("[data-close]")?.focus();
  }, []);

  // Unmounting the dialog takes it out of the top layer. This does not wait for the close
  // event, which some browsers skip after Esc, leaving a hidden popup that cannot reopen.
  const close = onClose;

  return (
    <dialog
      ref={dialog}
      className="lightbox"
      aria-label={alt}
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // Only a click on the dim area outside the picture lands on the dialog itself.
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="lightbox-bar">
        <a
          className="icon-button"
          href={src}
          target="_blank"
          rel="noreferrer"
          aria-label="Open in a new tab"
          title="Open in a new tab"
        >
          <ExternalLink size={17} />
        </a>
        <a
          className="icon-button"
          href={src}
          download
          aria-label="Download"
          title="Download"
        >
          <Download size={17} />
        </a>
        <button
          type="button"
          className="icon-button"
          onClick={close}
          aria-label="Close"
          title="Close (Esc)"
          data-close
        >
          <X size={18} />
        </button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- private API image or local preview */}
      <img src={src} alt={alt} />
    </dialog>
  );
}
