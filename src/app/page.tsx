import { LogoMark } from "@/components/layout/logo";

export default function HomePage() {
  return (
    <section className="flex flex-col items-center gap-4 py-10 text-center">
      <LogoMark className="h-20" />
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Pin it. Tag them. Get it fixed.</h1>
      <p className="text-muted-foreground max-w-prose">
        Report a pothole, garbage blackspot, open drain or broken streetlight in Bengaluru in under 30 seconds. We route
        it to the right authority and post it on X.
      </p>
    </section>
  );
}
