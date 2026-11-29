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
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { RolesGuard } from "../../common/guards/roles.guard";
import { AuthGuard } from "../auth/guards/auth.guard";
import { Actor } from "../auth/interfaces/actor.interface";
import { AdminService } from "./admin.service";

@ApiTags("admin")
@ApiBearerAuth()
@UseGuards(AuthGuard, RolesGuard)
@Roles("admin")
@Controller("admin")
export class AdminController {
  constructor(private readonly service: AdminService) {}

  @Get("users")
  users(
    @CurrentUser()
    actor: Actor,
  ) {
    return this.service.users(actor);
  }

  @Get("workshops")
  workshops(
    @CurrentUser()
    actor: Actor,
  ) {
    return this.service.workshops(actor);
  }

  @Post("artisans")
  create(
    @CurrentUser()
    actor: Actor,
    @Body()
    body: unknown,
  ) {
    return this.service.create(actor, body);
  }

  @Patch("workshops/:id/approval")
  approval(
    @CurrentUser()
    actor: Actor,
    @Param("id")
    key: string,
    @Body()
    body: unknown,
  ) {
    return this.service.approval(actor, key, body);
  }

  @Patch("workshops/:id")
  updateWorkshop(
    @CurrentUser()
    actor: Actor,
    @Param("id")
    key: string,
    @Body()
    body: unknown,
  ) {
    return this.service.updateWorkshop(actor, key, body);
  }

  @Patch("users/:id")
  account(
    @CurrentUser()
    actor: Actor,
    @Param("id")
    key: string,
    @Body()
    body: unknown,
  ) {
    return this.service.account(actor, key, body);
  }

  @Get("artworks")
  artworks(
    @CurrentUser()
    actor: Actor,
    @Query()
    query: unknown,
  ) {
    return this.service.artworks(actor, query);
  }

  @Patch("artworks/:id/approval")
  approveArtwork(
    @CurrentUser()
    actor: Actor,
    @Param("id")
    key: string,
    @Body()
    body: unknown,
  ) {
    return this.service.approveArtwork(actor, key, body);
  }

  @Get("artworks/:id/listings")
  artworkListings(
    @CurrentUser()
    actor: Actor,
    @Param("id")
    key: string,
  ) {
    return this.service.artworkListings(actor, key);
  }

  @Post("artworks")
  createArtwork(
    @CurrentUser()
    actor: Actor,
    @Body()
    body: unknown,
  ) {
    return this.service.createArtwork(actor, body);
  }

  @Patch("artworks/:id")
  editArtwork(
    @CurrentUser()
    actor: Actor,
    @Param("id")
    key: string,
    @Body()
    body: unknown,
  ) {
    return this.service.editArtwork(actor, key, body);
  }

  @Delete("artworks/:id")
  deleteArtwork(
    @CurrentUser()
    actor: Actor,
    @Param("id")
    key: string,
  ) {
    return this.service.deleteArtwork(actor, key);
  }
}
