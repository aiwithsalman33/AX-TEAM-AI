import { TextLink } from "@/components/page";

export default function NotFound() {
  return (
    <div className="mx-auto grid max-w-md justify-items-center gap-3 p-8 text-center">
      <h1 className="text-lg font-semibold">Page not found</h1>
      <p className="text-sm text-muted-foreground">It does not exist, or you do not have access to it.</p>
      <TextLink href="/">Go to your dashboard</TextLink>
    </div>
  );
}
