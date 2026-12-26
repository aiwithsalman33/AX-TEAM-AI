import Image from "next/image";

/** The company logo with the name of this app. */
export const Logo = () => (
  <span className="flex items-center gap-3">
    <Image src="/logo.png" alt="Axxeler" width={640} height={165} className="h-7 w-auto" priority unoptimized />
    <span className="rounded-lg bg-primary px-2 py-1 text-xs font-semibold whitespace-nowrap text-primary-foreground">AX Team</span>
  </span>
);
