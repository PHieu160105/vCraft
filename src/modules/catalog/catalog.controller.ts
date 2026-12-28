import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthGuard } from "../auth/guards/auth.guard";
import { Actor } from "../auth/interfaces/actor.interface";
import { CatalogService } from "./catalog.service";

import { WorkshopReviewsService } from "./workshop-reviews.service";

@ApiTags("catalog")
@Controller()
export class CatalogController {
  constructor(
    private readonly service: CatalogService,
    private readonly reviews: WorkshopReviewsService,
  ) {}

  @Get("workshops")
  workshops() {
    return this.service.workshops();
  }

  @Get("workshops/:id")
  workshop(
    @Param("id")
    key: string,
  ) {
    return this.service.workshop(key);
  }

  @Get("workshops/:id/reviews")
  workshopReviews(@Param("id") key: string, @Query("page") page: unknown) {
    return this.reviews.list(key, page);
  }

  @Post("workshops/:id/reviews")
  @UseGuards(AuthGuard, RolesGuard)
  @Roles("buyer")
  createWorkshopReview(
    @Param("id") key: string,
    @CurrentUser() actor: Actor,
    @Body() body: unknown,
  ) {
    return this.reviews.create(key, actor, body);
  }

  @Get("products")
  products(
    @Query()
    query: unknown,
  ) {
    return this.service.products(query);
  }

  @Get("products/:id")
  product(
    @Param("id")
    key: string,
  ) {
    return this.service.product(key);
  }

  @Get("studio")
  @UseGuards(AuthGuard, RolesGuard)
  @Roles("artisan")
  studio(
    @CurrentUser()
    actor: Actor,
  ) {
    return this.service.studio(actor);
  }

  @Patch("studio")
  @UseGuards(AuthGuard, RolesGuard)
  @Roles("artisan")
  updateStudio(
    @CurrentUser()
    actor: Actor,
    @Body()
    body: unknown,
  ) {
    return this.service.updateStudio(actor, body);
  }

  @Get("studio/products")
  @UseGuards(AuthGuard, RolesGuard)
  @Roles("artisan")
  ownProducts(
    @CurrentUser()
    actor: Actor,
  ) {
    return this.service.ownProducts(actor);
  }

  @Post("studio/products")
  @UseGuards(AuthGuard, RolesGuard)
  @Roles("artisan")
  createProduct(
    @CurrentUser()
    actor: Actor,
    @Body()
    body: unknown,
  ) {
    return this.service.createProduct(actor, body);
  }

  @Patch("studio/products/:id")
  @UseGuards(AuthGuard, RolesGuard)
  @Roles("artisan")
  editProduct(
    @CurrentUser()
    actor: Actor,
    @Param("id")
    key: string,
    @Body()
    body: unknown,
  ) {
    return this.service.editProduct(actor, key, body);
  }

  @Get("studio/workshop-products")
  @UseGuards(AuthGuard, RolesGuard)
  @Roles("artisan")
  ownWorkshopProducts(
    @CurrentUser()
    actor: Actor,
  ) {
    return this.service.ownWorkshopProducts(actor);
  }

  @Post("studio/workshop-products")
  @UseGuards(AuthGuard, RolesGuard)
  @Roles("artisan")
  createWorkshopProduct(
    @CurrentUser()
    actor: Actor,
    @Body()
    body: unknown,
  ) {
    return this.service.createWorkshopProduct(actor, body);
  }

  @Patch("studio/workshop-products/:id")
  @UseGuards(AuthGuard, RolesGuard)
  @Roles("artisan")
  editWorkshopProduct(
    @CurrentUser()
    actor: Actor,
    @Param("id")
    key: string,
    @Body()
    body: unknown,
  ) {
    return this.service.editWorkshopProduct(actor, key, body);
  }

  @Delete("studio/workshop-products/:id")
  @UseGuards(AuthGuard, RolesGuard)
  @Roles("artisan")
  deleteWorkshopProduct(
    @CurrentUser()
    actor: Actor,
    @Param("id")
    key: string,
  ) {
    return this.service.deleteWorkshopProduct(actor, key);
  }
}
