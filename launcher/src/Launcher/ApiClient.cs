using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using Dnf60.Common;

namespace Dnf60.Launcher
{
    /// <summary>接口调用失败。Status 为 HTTP 状态码，网络错误时为 0。</summary>
    public class ApiException : Exception
    {
        public readonly int Status;

        public ApiException(string message, int status) : base(message)
        {
            Status = status;
        }

        public ApiException(string message, int status, Exception inner) : base(message, inner)
        {
            Status = status;
        }
    }

    /// <summary>服务端 HTTP 接口封装（HttpWebRequest + JavaScriptSerializer）。所有方法均为阻塞调用，只在后台线程使用。</summary>
    public class ApiClient
    {
        public const string UserAgent = "DNF60Launcher/1.0";
        private readonly string baseUrl;

        public ApiClient(string baseUrl)
        {
            this.baseUrl = Util.NormalizeUrl(baseUrl);
        }

        public string BaseUrl { get { return baseUrl; } }

        public static void InitNetwork()
        {
            try
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls11 | SecurityProtocolType.Tls;
            }
            catch { }
            ServicePointManager.Expect100Continue = false;
            ServicePointManager.DefaultConnectionLimit = 8;
        }

        public string Url(string rel)
        {
            if (rel.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || rel.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return rel;
            return baseUrl + (rel.StartsWith("/") ? "" : "/") + rel;
        }

        public HttpWebRequest Create(string url, string method, int timeoutMs)
        {
            HttpWebRequest r = (HttpWebRequest)WebRequest.Create(url);
            r.Method = method;
            r.Timeout = timeoutMs;
            r.ReadWriteTimeout = Math.Max(timeoutMs, 30000);
            r.UserAgent = UserAgent;
            r.KeepAlive = true;
            return r;
        }

        public IDictionary<string, object> GetObj(string path)
        {
            return Json.Obj(Send("GET", path, null, 15000));
        }

        public object Get(string path)
        {
            return Send("GET", path, null, 15000);
        }

        public IDictionary<string, object> PostObj(string path, object body, int timeoutMs)
        {
            return Json.Obj(Send("POST", path, body, timeoutMs));
        }

        private object Send(string method, string path, object body, int timeoutMs)
        {
            HttpWebRequest req = Create(Url(path), method, timeoutMs);
            req.Accept = "application/json";
            req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            try
            {
                if (body != null)
                {
                    byte[] data = Encoding.UTF8.GetBytes(Json.Stringify(body));
                    req.ContentType = "application/json; charset=utf-8";
                    req.ContentLength = data.Length;
                    using (Stream s = req.GetRequestStream()) s.Write(data, 0, data.Length);
                }
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    string text = ReadAll(resp);
                    try { return Json.Parse(text); }
                    catch (Exception ex) { throw new ApiException("服务器返回的数据无法解析：" + ex.Message, (int)resp.StatusCode); }
                }
            }
            catch (WebException ex)
            {
                throw Wrap(ex, Url(path));
            }
        }

        /// <summary>把 WebException 转为带中文说明的 ApiException（优先使用服务端 {"error": "..."}）。</summary>
        public static ApiException Wrap(WebException ex, string url)
        {
            HttpWebResponse r = ex.Response as HttpWebResponse;
            if (r != null)
            {
                int code = (int)r.StatusCode;
                string msg = null;
                try
                {
                    using (r)
                    {
                        IDictionary<string, object> d = Json.Obj(Json.Parse(ReadAll(r)));
                        msg = Json.Str(d, "error", null);
                    }
                }
                catch { }
                if (string.IsNullOrEmpty(msg)) msg = "服务器返回 HTTP " + code + (code == 404 ? "（接口或文件不存在）" : "");
                return new ApiException(msg, code, ex);
            }
            string m;
            switch (ex.Status)
            {
                case WebExceptionStatus.ConnectFailure: m = "无法连接服务器，请确认服务器地址与网络（" + url + "）"; break;
                case WebExceptionStatus.NameResolutionFailure: m = "无法解析服务器地址（" + url + "）"; break;
                case WebExceptionStatus.Timeout: m = "连接服务器超时"; break;
                case WebExceptionStatus.ConnectionClosed:
                case WebExceptionStatus.ReceiveFailure:
                case WebExceptionStatus.KeepAliveFailure: m = "与服务器的连接中断"; break;
                case WebExceptionStatus.SecureChannelFailure:
                case WebExceptionStatus.TrustFailure: m = "HTTPS 安全连接失败"; break;
                default: m = "网络错误：" + ex.Message; break;
            }
            return new ApiException(m, 0, ex);
        }

        public static string ReadAll(WebResponse resp)
        {
            using (Stream s = resp.GetResponseStream())
            using (StreamReader r = new StreamReader(s, Encoding.UTF8)) return r.ReadToEnd();
        }
    }
}
