import { Module } from "@nestjs/common";
import { MailService } from "./mail.service";
import { ConfigService } from "@nestjs/config";
import { StorageModule } from "../storage/storage.module";
import { MAIL_PROVIDER } from "./providers/mail-provider";
import { MockMailProvider } from "./providers/mock-mail.provider";
import { SmtpMailProvider } from "./providers/smtp-mail.provider";
import { BrevoMailProvider } from "./providers/brevo-mail.provider";

@Module({
  imports: [StorageModule],
  providers: [MailService, {
    provide: MAIL_PROVIDER, inject: [ConfigService],
    useFactory: (config: ConfigService) => {
      switch (config.get("MAIL_PROVIDER")) {
        case "brevo": return new BrevoMailProvider(config);
        case "smtp": return new SmtpMailProvider(config);
        default: return new MockMailProvider();
      }
    },
  }],
  exports: [MailService],
})
export class MailModule {}
