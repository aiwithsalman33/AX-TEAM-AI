import { compose } from "./database";

export default function teardown() {
  compose("down", "-v", "--timeout", "1");
}
