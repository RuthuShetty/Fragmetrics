import { useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";

interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  wrapperStyle?: React.CSSProperties;
}

export function PasswordInput({
  className = "fm-input",
  style,
  wrapperStyle,
  ...rest
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        width: "100%",
        ...wrapperStyle,
      }}
    >
      <input
        {...rest}
        type={visible ? "text" : "password"}
        className={className}
        style={{
          paddingRight: "38px",
          width: "100%",
          ...style,
        }}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        title={visible ? "Hide password" : "Show password"}
        style={{
          position: "absolute",
          right: "8px",
          background: "transparent",
          border: "none",
          padding: "4px",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          color: visible ? "var(--game-primary)" : "var(--text-muted)",
          cursor: "pointer",
        }}
      >
        {visible ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
}
