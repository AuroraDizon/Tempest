package app.solless.tempest;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/* Finds the home servers on this network: it calls out, and they answer with their port. */
class Find {
    /* ["192.168.1.20:47931"], empty when nobody answers within about a second */
    static String servers(int port) {
        Set<String> found = new LinkedHashSet<String>();
        DatagramSocket s = null;
        try {
            s = new DatagramSocket();
            s.setBroadcast(true);
            byte[] call = "solless-sync?".getBytes("US-ASCII");
            List<InetAddress> to = new ArrayList<InetAddress>();
            to.add(InetAddress.getByName("255.255.255.255"));
            to.add(InetAddress.getByName("127.0.0.1"));
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces()))
                if (n.isUp() && !n.isLoopback()) for (InterfaceAddress a : n.getInterfaceAddresses()) if (a.getBroadcast() != null) to.add(a.getBroadcast());
            long start = System.currentTimeMillis(), now;
            int calls = 0;
            while ((now = System.currentTimeMillis() - start) < 1200) {
                if (now >= calls * 250 && calls < 3) { // a call can get lost
                    calls++;
                    for (InetAddress a : to) try { s.send(new DatagramPacket(call, call.length, a, port)); } catch (Exception e) { /* that network is off */ }
                }
                DatagramPacket p = new DatagramPacket(new byte[64], 64);
                s.setSoTimeout(100);
                try { s.receive(p); } catch (SocketTimeoutException e) { continue; }
                String t = new String(p.getData(), 0, p.getLength(), "US-ASCII");
                if (t.matches("solless-sync! \\d{1,5}")) found.add('"' + p.getAddress().getHostAddress() + ":" + t.substring(14) + '"');
            }
        } catch (Exception e) { /* no network */ } finally { if (s != null) s.close(); }
        StringBuilder b = new StringBuilder("[");
        for (String f : found) b.append(b.length() > 1 ? "," : "").append(f);
        return b.append("]").toString();
    }
}
