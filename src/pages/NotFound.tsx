import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="flex flex-1 items-center justify-center py-16">
      <Card tone="navy" className="ledger-sheet w-full max-w-sm overflow-hidden text-center">
        <div className="flex flex-col items-center gap-1 px-6 py-8">
          <span className="figure font-display text-display-lg text-primary">404</span>
          <h1 className="font-headline text-headline-md text-foreground">Page not found</h1>
          <p className="text-body-md text-muted-foreground">This page doesn't exist.</p>
        </div>
        <div className="border-t border-border bg-muted/50 px-6 py-3">
          {/* A router link: the app runs from a file in a hash router, where href="/" leads nowhere. */}
          <Button asChild>
            <Link to="/">Return to Home</Link>
          </Button>
        </div>
      </Card>
    </div>
  );
};

export default NotFound;
