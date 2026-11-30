import Link from "next/link";

/** Frame for signed-out pages (sign-in, privacy, account deletion): brand bar, no app navigation. */
export function PublicFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="al-public">
      <header className="al-top">
        <Link href="/signin" className="al-brand" aria-label="AgentLedger sign in">
          <img src="/brand/logo-mark.svg" alt="" width={28} height={28} />
          <span className="al-word">AgentLedger</span>
        </Link>
        <div className="al-acts">
          <Link className="al-pill" href="/signin">Sign in</Link>
        </div>
      </header>
      <main className="al-main">{children}</main>
    </div>
  );
}
