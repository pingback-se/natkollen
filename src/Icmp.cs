// Skickar ICMP Echo (ping) med valfri TTL via Windows egen ICMP-funktion (iphlpapi.dll).
// Kräver inga administratörsrättigheter – samma API som Windows tracert använder.
using System;
using System.Net;
using System.Runtime.InteropServices;

namespace Natkollen
{
    static class Icmp
    {
        public const int Lyckad = 0;            // IP_SUCCESS – målet svarade
        public const int TtlUtgick = 11013;     // IP_TTL_EXPIRED_TRANSIT – en router på vägen svarade
        public const int TidenGickUt = 11010;   // IP_REQ_TIMED_OUT

        [StructLayout(LayoutKind.Sequential)]
        struct IP_OPTION_INFORMATION
        {
            public byte Ttl;
            public byte Tos;
            public byte Flags;
            public byte OptionsSize;
            public IntPtr OptionsData;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct ICMP_ECHO_REPLY
        {
            public uint Address;
            public uint Status;
            public uint RoundTripTime;
            public ushort DataSize;
            public ushort Reserved;
            public IntPtr Data;
            public IP_OPTION_INFORMATION Options;
        }

        [DllImport("iphlpapi.dll", SetLastError = true)]
        static extern IntPtr IcmpCreateFile();

        [DllImport("iphlpapi.dll", SetLastError = true)]
        static extern bool IcmpCloseHandle(IntPtr handle);

        [DllImport("iphlpapi.dll", SetLastError = true)]
        static extern uint IcmpSendEcho(IntPtr handle, uint destinationAddress, byte[] requestData, ushort requestSize,
            ref IP_OPTION_INFORMATION requestOptions, IntPtr replyBuffer, uint replySize, uint timeout);

        static readonly byte[] Data = System.Text.Encoding.ASCII.GetBytes("pingback natkollen pingback natk"); // 32 byte, som Windows ping

        /// <summary>Skickar ett paket. Returnerar status; fran = adressen som svarade, rtt = svarstid i ms (-1 om inget svar).</summary>
        public static int Skicka(IPAddress mal, int ttl, int timeoutMs, out IPAddress fran, out int rtt)
        {
            fran = null;
            rtt = -1;
            IntPtr handle = IcmpCreateFile();
            if (handle == IntPtr.Zero || handle == new IntPtr(-1)) return -1;
            int storlek = Marshal.SizeOf(typeof(ICMP_ECHO_REPLY)) + Data.Length + 64;
            IntPtr buffer = Marshal.AllocHGlobal(storlek);
            try
            {
                for (int i = 0; i < storlek; i++) Marshal.WriteByte(buffer, i, 0);
                var opt = new IP_OPTION_INFORMATION();
                opt.Ttl = (byte)ttl;
                uint adress = BitConverter.ToUInt32(mal.GetAddressBytes(), 0);
                uint antal = IcmpSendEcho(handle, adress, Data, (ushort)Data.Length, ref opt, buffer, (uint)storlek, (uint)timeoutMs);
                int fel = antal == 0 ? Marshal.GetLastWin32Error() : 0;
                var svar = (ICMP_ECHO_REPLY)Marshal.PtrToStructure(buffer, typeof(ICMP_ECHO_REPLY));
                if (svar.Address != 0 && (antal != 0 || svar.Status != 0))
                {
                    fran = new IPAddress((long)svar.Address);
                    rtt = (int)svar.RoundTripTime;
                    return (int)svar.Status;
                }
                return antal == 0 ? (fel != 0 ? fel : TidenGickUt) : (int)svar.Status;
            }
            finally
            {
                Marshal.FreeHGlobal(buffer);
                IcmpCloseHandle(handle);
            }
        }
    }
}
