//package 03-03-2026;
import java.util.*;

public class LongestCommonSubstring {
    public static void main(String[] args) {
        Scanner scan = new Scanner(System.in);
        String s1 = scan.nextLine();
        String s2 = scan.nextLine();
        int Row = s1.length();
        int Col = s2.length();
        int maxLen = 0;
        int [][] dp = new int [Row][Col];
        for(int rowIndex = 1;rowIndex<Row+1;rowIndex++){
            for(int colIndex = 1;colIndex<Col+1;colIndex++){
                if (s1.charAt(rowIndex-1)== s2.charAt(colIndex-1)){
                    dp[rowIndex][colIndex] = dp[rowIndex-1][colIndex-1]+1;
                    maxLen = Math.max(maxLen,dp[rowIndex][colIndex]);
                }
            }
        }
        System.out.print(maxLen);
    }
}
