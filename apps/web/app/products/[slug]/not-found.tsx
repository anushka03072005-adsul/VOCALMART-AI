import Link from "next/link";

export default function ProductNotFound() {
  return (
    <div className="space-y-4">
      <h1 className="text-4xl font-extrabold">Product not found</h1>
      <p>This product doesn’t exist or is no longer available.</p>
      <Link href="/products" className="underline underline-offset-4">Back to all products</Link>
    </div>
  );
}
