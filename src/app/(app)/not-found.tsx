import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";

export default function NotFound() {
  return (
    <EmptyState title="There's nothing here" message="It may have been deleted.">
      <Button variant="quiet" href="/">Go to Today</Button>
    </EmptyState>
  );
}
