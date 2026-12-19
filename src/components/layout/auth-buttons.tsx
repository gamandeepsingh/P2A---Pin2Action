import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { Button } from "@/components/ui/button";

/** Reads the session — render inside <Suspense> (Cache Components). */
export function AuthButtons() {
  return (
    <>
      <Show when="signed-out">
        <SignInButton mode="modal">
          <Button size="sm" variant="outline" className="rounded-full">
            Sign in
          </Button>
        </SignInButton>
      </Show>
      <Show when="signed-in">
        <UserButton />
      </Show>
    </>
  );
}
