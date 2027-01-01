package com.dnfcn.server.net;

import io.netty.buffer.ByteBuf;
import io.netty.buffer.Unpooled;
import io.netty.channel.embedded.EmbeddedChannel;
import org.junit.jupiter.api.Test;

import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class TcpRelayTest {

    private static byte[] registerFrame(long accountId) {
        return Unpooled.buffer(12)
                .writeShortLE(0)
                .writeShortLE(12)
                .writeIntLE((int) accountId)
                .writeIntLE(0)
                .array();
    }

    private static byte[] forwardFrame(long src, long dst, byte[] payload) {
        ByteBuf b = Unpooled.buffer(12 + payload.length);
        b.writeShortLE(1);
        b.writeShortLE(12 + payload.length);
        b.writeIntLE((int) src);
        b.writeIntLE((int) dst);
        b.writeBytes(payload);
        byte[] out = new byte[b.readableBytes()];
        b.readBytes(out);
        b.release();
        return out;
    }

    @Test
    void registersFragmentedAndForwardsExactA12Frame() {
        Set<Long> online = Set.of(1L, 35L);
        TcpRelay relay = new TcpRelay(online::contains, null);

        EmbeddedChannel c1 = new EmbeddedChannel(new TcpRelay.Decoder(), new TcpRelay.Handler(relay));
        EmbeddedChannel c35 = new EmbeddedChannel(new TcpRelay.Decoder(), new TcpRelay.Handler(relay));

        byte[] reg1 = registerFrame(1);
        c1.writeInbound(Unpooled.wrappedBuffer(reg1, 0, 2));
        c1.writeInbound(Unpooled.wrappedBuffer(reg1, 2, 10));
        c35.writeInbound(Unpooled.wrappedBuffer(registerFrame(35)));

        assertEquals(2, relay.activeCount());
        assertNull(c1.readOutbound(), "REGISTER must not emit 0:1 or any reply");
        assertNull(c35.readOutbound(), "REGISTER must not emit 0:1 or any reply");

        byte[] payload = new byte[]{
                0x02, 0x05, 0x00, 0x00, 0x00, 0x0A, 0x00, 0x01, 0x00, 0x00,
                0x00, 0x00, 0x5E, (byte) 0xF2, (byte) 0xFA, (byte) 0xF7, 0x52, 0x42, 0x62
        };
        c1.writeInbound(Unpooled.wrappedBuffer(forwardFrame(1, 35, payload)));

        ByteBuf delivered = c35.readOutbound();
        assertNotNull(delivered);
        assertEquals(31, delivered.readableBytes());
        assertEquals(3, delivered.readUnsignedShortLE(), "FORWARD type 1 must be rewritten to 3");
        assertEquals(31, delivered.readUnsignedShortLE());
        assertEquals(1, delivered.readUnsignedIntLE());
        assertEquals(35, delivered.readUnsignedIntLE());
        byte[] gotPayload = new byte[19];
        delivered.readBytes(gotPayload);
        assertArrayEquals(payload, gotPayload);
        delivered.release();

        c1.finishAndReleaseAll();
        c35.finishAndReleaseAll();
        assertEquals(0, relay.activeCount());
    }

    @Test
    void rejectsOfflineRegisterAndUnregisteredForward() {
        TcpRelay relay = new TcpRelay(id -> id == 1L, null);

        EmbeddedChannel offline = new EmbeddedChannel(new TcpRelay.Decoder(), new TcpRelay.Handler(relay));
        offline.writeInbound(Unpooled.wrappedBuffer(registerFrame(999)));
        assertEquals(0, relay.activeCount());
        assertFalse(offline.isOpen());

        EmbeddedChannel unreg = new EmbeddedChannel(new TcpRelay.Decoder(), new TcpRelay.Handler(relay));
        unreg.writeInbound(Unpooled.wrappedBuffer(forwardFrame(1, 35, new byte[]{1, 2, 3})));
        assertFalse(unreg.isOpen());
    }
}
