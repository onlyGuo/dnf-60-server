using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Web.Script.Serialization;

namespace Dnf60.Common
{
    /// <summary>基于 JavaScriptSerializer 的 JSON 小工具：解析为 Dictionary/object[]，并按类型安全取值。</summary>
    public static class Json
    {
        public static JavaScriptSerializer NewSerializer()
        {
            JavaScriptSerializer s = new JavaScriptSerializer();
            s.MaxJsonLength = int.MaxValue;
            s.RecursionLimit = 256;
            return s;
        }

        public static object Parse(string text)
        {
            if (text == null || text.Trim().Length == 0) return null;
            return NewSerializer().DeserializeObject(text);
        }

        public static string Stringify(object o)
        {
            return NewSerializer().Serialize(o);
        }

        public static IDictionary<string, object> Obj(object o)
        {
            return o as IDictionary<string, object>;
        }

        public static IDictionary<string, object> Obj(IDictionary<string, object> d, string key)
        {
            object v;
            if (d == null || !d.TryGetValue(key, out v)) return null;
            return v as IDictionary<string, object>;
        }

        /// <summary>取数组；DeserializeObject 返回 object[]，兼容 ArrayList。</summary>
        public static object[] Arr(object o)
        {
            object[] a = o as object[];
            if (a != null) return a;
            ICollection c = o as ICollection;
            if (c != null && !(o is IDictionary))
            {
                object[] r = new object[c.Count];
                c.CopyTo(r, 0);
                return r;
            }
            return new object[0];
        }

        public static object[] Arr(IDictionary<string, object> d, string key)
        {
            object v;
            if (d == null || !d.TryGetValue(key, out v)) return new object[0];
            return Arr(v);
        }

        public static object Get(IDictionary<string, object> d, string key)
        {
            object v;
            if (d == null || !d.TryGetValue(key, out v)) return null;
            return v;
        }

        public static string Str(IDictionary<string, object> d, string key, string def)
        {
            object v = Get(d, key);
            if (v == null) return def;
            if (v is string) return (string)v;
            if (v is IFormattable) return ((IFormattable)v).ToString(null, CultureInfo.InvariantCulture);
            return v.ToString();
        }

        public static long Long(IDictionary<string, object> d, string key, long def)
        {
            object v = Get(d, key);
            if (v == null) return def;
            try
            {
                if (v is string)
                {
                    long r;
                    return long.TryParse((string)v, NumberStyles.Integer, CultureInfo.InvariantCulture, out r) ? r : def;
                }
                if (v is bool) return (bool)v ? 1 : 0;
                return Convert.ToInt64(v, CultureInfo.InvariantCulture);
            }
            catch
            {
                return def;
            }
        }

        public static bool Bool(IDictionary<string, object> d, string key, bool def)
        {
            object v = Get(d, key);
            if (v == null) return def;
            if (v is bool) return (bool)v;
            if (v is string)
            {
                string s = ((string)v).Trim().ToLowerInvariant();
                if (s == "true" || s == "1" || s == "yes") return true;
                if (s == "false" || s == "0" || s == "no") return false;
                return def;
            }
            try { return Convert.ToDouble(v, CultureInfo.InvariantCulture) != 0; }
            catch { return def; }
        }
    }
}
