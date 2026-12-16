import { MailProvider } from "./mail-provider";
export class MockMailProvider implements MailProvider {
  readonly mode = "mock" as const;
  async send() { return {}; }
}
