import { Waypoints } from "lucide-react";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";

export default function NotFound() {
  return (
    <EmptyState icon={Waypoints} title="There's nothing here" message="It may have been deleted." className="py-24">
      <Button href="/">Go to Today</Button>
    </EmptyState>
  );
}
