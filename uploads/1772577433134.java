import java.util.*;
public class VowelCount {
    private static boolean isVowel (char ch){
            return (ch == 'a' || ch == 'e' || ch == 'i' || ch == 'o' || ch == 'u');
    }
    public static void main(String[] args) {
        Scanner scan = new Scanner(System.in);
        String S = scan.nextLine().toLowerCase();
        int length = S.length();
        int count = 0;
        for(char ch : S.toCharArray()){
            if (isVowel(ch)){
                count++;
            }
        }
        System.out.println(count);
    }
}