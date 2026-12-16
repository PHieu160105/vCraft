import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { validateEnvironment } from "./config/environment.validation";
import { AdminModule } from "./modules/admin/admin.module";
import { AuthModule } from "./modules/auth/auth.module";
import { BatchesModule } from "./modules/batches/batches.module";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { HealthModule } from "./modules/health/health.module";
import { MailModule } from "./modules/mail/mail.module";
import { MediaModule } from "./modules/media/media.module";
import { NewsModule } from "./modules/news/news.module";
import { QuotesModule } from "./modules/quotes/quotes.module";
import { CartModule } from "./modules/cart/cart.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { DashboardModule } from "./modules/dashboard/dashboard.module";
import { MetricsModule } from "./modules/metrics/metrics.module";
import { RedisModule } from "./modules/redis/redis.module";
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    MetricsModule,
    RedisModule,
    AuthModule,
    CatalogModule,
    AdminModule,
    QuotesModule,
    CartModule,
    NotificationsModule,
    DashboardModule,
    BatchesModule,
    MailModule,
    NewsModule,
    MediaModule,
    HealthModule,
  ],
})
export class AppModule {}
