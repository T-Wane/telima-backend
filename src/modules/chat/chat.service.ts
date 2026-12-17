import { BadRequestException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { SenderRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { STORAGE_PROVIDER, StorageProvider } from '../storage/storage-provider.interface';
import { BroadcastService } from '../events/services/broadcast.service';
import { WsEvents } from '../events/events.constants';
import { DomainEvents } from '../domain-events/domain-events.constants';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { ChatMessageSentEvent } from '../domain-events/events/domain-events';

// Module Chat (Sprint 3) : messagerie 1:1 client<->chauffeur, contextuelle a une course
// active (trip_id). Persistee en base + transport temps reel via Socket.io. Ne depend
// d'aucun autre module metier (TripsModule/DispatchModule) : verifie l'appartenance a la
// course directement via PrismaService (global), evitant toute dependance circulaire.
@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storageProvider: StorageProvider,
    private readonly broadcast: BroadcastService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async getMessages(tripId: string, userId: string) {
    await this.participantRole(tripId, userId);
    return this.prisma.chatMessage.findMany({
      where: { tripId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async uploadAudio(file: { buffer: Buffer; originalname: string; mimetype: string }) {
    return this.storageProvider.upload({
      buffer: file.buffer,
      originalName: file.originalname,
      mimeType: file.mimetype,
      folder: 'chat/audio',
    });
  }

  async createMessage(
    tripId: string,
    senderId: string,
    roleHint: SenderRole,
    content?: string,
    audioUrl?: string,
  ) {
    if (!content && !audioUrl) {
      throw new BadRequestException('content ou audioUrl requis');
    }
    // Le role vient de la course (client ou chauffeur de CETTE course), pas du role du compte :
    // un chauffeur qui commande une course dans l'appli client est le client de cette course.
    const senderRole = await this.participantRole(tripId, senderId, roleHint);

    const message = await this.prisma.chatMessage.create({
      data: { tripId, senderId, senderRole, content, audioUrl },
    });

    this.broadcast.emitToTrip(tripId, WsEvents.MessageReceived, message);

    const event: ChatMessageSentEvent = {
      messageId: message.id,
      tripId,
      senderId,
      senderRole: senderRole === SenderRole.driver ? 'driver' : 'client',
    };
    this.eventEmitter.emit(DomainEvents.ChatMessageSent, event);

    return message;
  }

  // Role de l'utilisateur dans cette course. Si la meme personne est a la fois le client et le chauffeur
  // (essai en solo), on garde le role indique par l'appli.
  private async participantRole(tripId: string, userId: string, hint?: SenderRole): Promise<SenderRole> {
    const trip = await this.prisma.trip.findUnique({
      where: { id: tripId },
      select: { clientId: true, driver: { select: { userId: true } } },
    });
    if (!trip) {
      throw new BadRequestException('Course introuvable');
    }
    const isClient = trip.clientId === userId;
    const isDriver = trip.driver?.userId === userId;
    if (!isClient && !isDriver) {
      throw new ForbiddenException('Vous ne participez pas à cette course');
    }
    if (isClient && isDriver) return hint ?? SenderRole.client;
    return isDriver ? SenderRole.driver : SenderRole.client;
  }
}
