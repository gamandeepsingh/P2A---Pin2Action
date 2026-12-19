import { LogoMark } from "@/components/layout/logo";
import { ReportForm } from "@/components/report/report-form";

export default function HomePage() {
  return (
    <div className="space-y-8">
      <section className="flex flex-col items-center gap-4 pt-6 text-center">
        <LogoMark className="h-16" />
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Pin it. Tag them. Get it fixed.</h1>
        <p className="text-muted-foreground max-w-prose">
          Report a pothole, garbage blackspot, open drain or broken streetlight in Bengaluru in under 30 seconds. We
          route it to the right authority and post it on X.
        </p>
      </section>
      <ReportForm />
    </div>
  );
}
