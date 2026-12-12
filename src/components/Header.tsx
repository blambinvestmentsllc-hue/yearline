"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export function Header() {
  const path = usePathname();
  const segment = path.split("/").filter(Boolean)[0] ?? "";
  const current = /^[A-Za-z][A-Za-z0-9.\-]{0,9}$/.test(segment) ? segment.toUpperCase() : "";
  const [value, setValue] = useState(current);
  const router = useRouter();

  useEffect(() => {
    setValue(current);
  }, [current]);

  return (
    <header className="topbar">
      <Link href="/" className="brand"><i />Yearline</Link>
      <form
        className="search"
        onSubmit={(event) => {
          event.preventDefault();
          const symbol = value.trim().toUpperCase();
          if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(symbol)) return;
          router.push(`/${encodeURIComponent(symbol)}`);
        }}
      >
        <input
          aria-label="Ticker"
          placeholder="Ticker, such as NVDA"
          value={value}
          onChange={(event) => setValue(event.target.value.toUpperCase())}
        />
        <button type="submit">Look up</button>
      </form>
    </header>
  );
}
