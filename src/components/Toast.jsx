import { useEffect, useState } from "react";

export function ToastContainer({ children }) {
  return <div className="app-notification-container">{children}</div>;
}

export default function Toast({
  message,
  type = "error",
  success = false,
  onClose,
  duration = 4000,
}) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (!message || !onClose || !duration) return undefined;
    const fadeTime = 200; // matches CSS fade out duration
    const dismissTimer = setTimeout(() => {
      setExiting(true);
      const removeTimer = setTimeout(onClose, fadeTime);
      return () => clearTimeout(removeTimer);
    }, duration - fadeTime);

    return () => clearTimeout(dismissTimer);
  }, [message, onClose, duration]);

  const handleManualClose = () => {
    setExiting(true);
    setTimeout(() => {
      onClose();
    }, 200);
  };

  if (!message) return null;

  const isSuccess = success || type === "success";
  return (
    <div
      className={`app-notification${isSuccess ? " success" : ""}${exiting ? " exiting" : ""}`}
      role={isSuccess ? "status" : "alert"}
    >
      <span>{message}</span>
      <button
        type="button"
        className="app-notification-close"
        aria-label="Dismiss notification"
        onClick={handleManualClose}
      >
        x
      </button>
      <span
        className="app-notification-line"
        style={{ animationDuration: `${duration}ms` }}
      />
    </div>
  );
}
