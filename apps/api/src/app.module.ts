import { DynamicModule, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { IpRateLimitGuard, RateLimitFilter, RateLimiter, UserRateLimitGuard } from './common/rate-limit.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { RolesGuard } from './auth/roles.guard.js';
import { SessionsService } from './auth/sessions.service.js';
import { TenantGuard } from './auth/tenant.guard.js';
import { TokensService } from './auth/tokens.service.js';
import { AuditService } from './common/audit.service.js';
import { DbService } from './common/db.service.js';
import { RequestContextMiddleware } from './common/request-context.middleware.js';
import { CONFIG, type Config } from './config.js';
import { AuditController } from './modules/audit.controller.js';
import { DepartmentsController } from './modules/departments.controller.js';
import { HealthController } from './modules/health.controller.js';
import { MeController } from './modules/me.controller.js';
import { MfaController } from './auth/mfa.controller.js';
import { MembershipsController } from './modules/memberships.controller.js';
import { PlatformController, PlatformUsersController } from './modules/platform.controller.js';
import { CoursesController } from './courses/courses.controller.js';
import { CoursesService } from './courses/courses.service.js';
import { LinksController } from './courses/links.controller.js';
import { LinksService } from './courses/links.service.js';
import { SearchController } from './search/search.controller.js';
import { SearchService } from './search/search.service.js';
import { LibraryController } from './library/library.controller.js';
import { LibraryService } from './library/library.service.js';
import { GoogleService } from './auth/google.service.js';
import { AiProvider, GeminiProvider } from './ai/ai.provider.js';
import { DocumentsController } from './documents/documents.controller.js';
import { DocumentsService } from './documents/documents.service.js';
import { FilesController } from './files/files.controller.js';
import { FoldersController } from './files/folders.controller.js';
import { FileStore } from './files/file-store.js';
import { FilesService } from './files/files.service.js';
import { FoldersService } from './files/folders.service.js';
import { BackupController } from './backup/backup.controller.js';
import { BackupService } from './backup/backup.service.js';
import { TutorController } from './tutor/tutor.controller.js';
import { TutorService } from './tutor/tutor.service.js';
import { NotificationsController } from './notifications/notifications.controller.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { BackgroundService } from './notifications/background.service.js';
import { RemindersService } from './notifications/reminders.service.js';
import { WakeService } from './notifications/wake.service.js';
import { ProgressController } from './progress/progress.controller.js';
import { ProgressService } from './progress/progress.service.js';
import { PlannerController } from './planner/planner.controller.js';
import { PlannerQueue } from './planner/planner.queue.js';
import { PlannerService } from './planner/planner.service.js';
import { UniversityController } from './modules/university.controller.js';
import { PushController } from './push/push.controller.js';
import { CronController } from './modules/cron.controller.js';
import { PushService } from './push/push.service.js';
import { EmailController } from './email/email.controller.js';
import { EmailService } from './email/email.service.js';
import { AlertsController } from './alerts/alerts.controller.js';
import { AlertsFilter } from './alerts/alerts.filter.js';
import { AlertsService } from './alerts/alerts.service.js';

@Module({})
export class AppModule implements NestModule {
  static forRoot(config: Config): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        AuthController,
        HealthController,
        MeController,
        MfaController,
        UniversityController,
        DepartmentsController,
        MembershipsController,
        AuditController,
        PlatformController,
        PlatformUsersController,
        PlannerController,
        LibraryController,
        SearchController,
        CoursesController,
        ProgressController,
        NotificationsController,
        DocumentsController,
        FilesController,
        FoldersController,
        LinksController,
        BackupController,
        TutorController,
        PushController,
        EmailController,
        AlertsController,
        CronController,
      ],
      providers: [
        { provide: CONFIG, useValue: config },
        DbService,
        AuditService,
        TokensService,
        SessionsService,
        GoogleService,
        PlannerService,
        LibraryService,
        SearchService,
        CoursesService,
        ProgressService,
        NotificationsService,
        DocumentsService,
        FileStore,
        FilesService,
        FoldersService,
        LinksService,
        BackupService,
        TutorService,
        { provide: AiProvider, useClass: GeminiProvider },
        PlannerQueue,
        PushService,
        RemindersService,
        WakeService,
        BackgroundService,
        EmailService,
        AlertsService,
        RateLimiter,
        // Global guards run in this order: limits per address, who you are, which university, what your role allows, limits per person and university.
        { provide: APP_GUARD, useClass: IpRateLimitGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: TenantGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: UserRateLimitGuard },
        // The last one that fits an error answers it.
        { provide: APP_FILTER, useClass: AlertsFilter },
        { provide: APP_FILTER, useClass: RateLimitFilter },
      ],
    };
  }

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}
