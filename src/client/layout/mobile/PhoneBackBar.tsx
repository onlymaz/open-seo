import { Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";

/** The title bar of the public pages on phones: the way back to the welcome screen. */
export function PhoneBackBar() {
  return (
    <header className="sticky top-0 z-20 flex h-12 w-full shrink-0 items-center bg-inherit px-4 md:hidden">
      <Link
        to="/home"
        className="-ml-2 flex h-11 items-center pr-3 text-[17px] text-primary active:opacity-50"
      >
        <ChevronLeft className="size-7" strokeWidth={2.2} aria-hidden />
        Back
      </Link>
    </header>
  );
}
